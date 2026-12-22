const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_walmart');

const RAYONS_WALMART_DEPART = [
  'https://www.walmart.ca/fr/browse/epicerie/fruits-et-legumes/10019-6000194327370',
  'https://www.walmart.ca/fr/browse/epicerie/produits-laitiers-et-oeufs/10019-6000194327369',
  'https://www.walmart.ca/fr/browse/epicerie/viande-fruits-de-mer-et-substituts/10019-6000194327366',
  'https://www.walmart.ca/fr/browse/epicerie/boulangerie/10019-6000194327364',
  'https://www.walmart.ca/fr/browse/epicerie/garde-manger/10019-6000194327368',
  'https://www.walmart.ca/fr/browse/epicerie/aliments-surgeles/10019-6000194327367',
  'https://www.walmart.ca/fr/browse/epicerie/boissons/10019-6000194327365',
  'https://www.walmart.ca/fr/browse/epicerie/croustilles-et-collations/10019-6000194327371',
  'https://www.walmart.ca/fr/browse/epicerie/charcuterie-et-plats-prepares/10019-6000194327372'
];

function trouverChrome() {
  const chemins = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
  ];
  return chemins.find(c => fs.existsSync(c));
}

function chargerCatalogue() {
  try {
    return JSON.parse(fs.readFileSync(FICHIER_CATALOGUE, 'utf-8'));
  } catch {
    return {};
  }
}

function nettoyerPrix(texte) {
  if (!texte) return null;
  const propre = String(texte).replace(/\s/g, '').replace(',', '.');
  const match = propre.match(/(\d+\.\d{2})/);
  if (match) return parseFloat(match[1]);
  const cents = propre.match(/^(\d{2})[¢c]$/i);
  if (cents) return parseFloat((parseInt(cents[1], 10) / 100).toFixed(2));
  return null;
}

function pauseAleatoire(minMs, maxMs) {
  const delai = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, delai));
}

async function defilerPageWalmart(page) {
  for (let i = 0; i < 8; i++) {
    await page.evaluate(() => window.scrollBy({ top: window.innerHeight * 1.35, behavior: 'smooth' }));
    await pauseAleatoire(500, 850);
  }
}

async function gererAntiRobotWalmart(page, context) {
  const estBloque = async (p) => {
    const titre = (await p.title().catch(() => '')).toLowerCase();
    if (titre.includes('robot') || titre.includes('human') || titre.includes('humain') || titre.includes('blocked')) return true;
    return await p.locator('#px-captcha, iframe[title*="Human verification" i], text=/robot ou humain|robot or human/i').first().isVisible().catch(() => false);
  };

  if (!(await estBloque(page))) return page;

  console.log('\n🛡️ Contrôle anti-robot Walmart détecté : tentative de résolution...');
  const zone = page.locator('#px-captcha, iframe[title*="Human verification" i]').first();
  const box = await zone.boundingBox().catch(() => null);

  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy, { steps: 18 }).catch(() => {});
    await pauseAleatoire(400, 700);
    await page.mouse.down().catch(() => {});
    await pauseAleatoire(9500, 11500);
    await page.mouse.up().catch(() => {});
    await pauseAleatoire(4500, 6500);
  }

  if (!(await estBloque(page))) {
    console.log('✅ Débloqué automatiquement ! Reprise...\n');
    return page;
  }

  console.log('⏳ Pause de refroidissement (2 min) avant ouverture d\'un onglet neuf...');
  await pauseAleatoire(115000, 130000);

  const nouvellePage = await context.newPage();
  await nouvellePage.goto('https://www.walmart.ca/fr/cp/epicerie/10019', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await pauseAleatoire(5000, 7500);
  await page.close().catch(() => {});

  while (await estBloque(nouvellePage)) {
    await pauseAleatoire(5000, 8000);
  }
  console.log('✅ Session Walmart rétablie !\n');
  return nouvellePage;
}

(async () => {
  const chromePath = trouverChrome();
  if (!chromePath) {
    console.log('❌ Google Chrome introuvable sur ce PC.');
    return;
  }

  const catalogue = chargerCatalogue();

  const processusChrome = spawn(chromePath, [
    '--remote-debugging-port=9222',
    `--user-data-dir=${DOSSIER_PROFIL}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--start-maximized',
    'https://www.walmart.ca/fr/cp/epicerie/10019'
  ], { detached: true, stdio: 'ignore' });

  console.log('🌙 Démarrage du robot Walmart (navigation directe par URL)...');
  await pauseAleatoire(5500, 7500);

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  const pages = context.pages();
  let page = pages.find(p => p.url().includes('walmart.ca')) || pages[pages.length - 1] || await context.newPage();

  page = await gererAntiRobotWalmart(page, context);
  await pauseAleatoire(2500, 4000);

  const rayonsSet = new Set(RAYONS_WALMART_DEPART);
  const liensAccueil = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('a[href*="/browse/epicerie/"], a[href*="/cp/epicerie/"]'))
      .map(a => a.href.split('?')[0].replace(/\/$/, ''))
      .filter(h => h.includes('walmart.ca/fr/') && !h.endsWith('/epicerie/10019'));
  });
  for (const l of liensAccueil) rayonsSet.add(l);

  const listeRayons = Array.from(rayonsSet);
  console.log(`📋 ${listeRayons.length} rayons d'épicerie Walmart à explorer.`);

  let totalArticlesWm = 0;
  let pagesTraitees = 0;

  for (let i = 0; i < listeRayons.length; i++) {
    const urlRayon = listeRayons[i];
    const nomRayon = decodeURIComponent(urlRayon.split('/epicerie/')[1]?.split('/')[0] || 'rayon');
    const vusDansRayon = new Set();
    console.log(`\n👉 [${i + 1}/${listeRayons.length}] Walmart : ${nomRayon}`);

    try {
      for (let numPage = 1; numPage <= 20; numPage++) {
        pagesTraitees++;
        if (pagesTraitees % 18 === 0) {
          console.log('   ⏳ Pause discrétion (45s)...');
          await pauseAleatoire(40000, 50000);
        }

        const urlPage = numPage === 1 ? urlRayon : `${urlRayon}?page=${numPage}`;
        await page.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await pauseAleatoire(3500, 5500);
        page = await gererAntiRobotWalmart(page, context);

        if (numPage === 1) {
          const sousRayons = await page.evaluate(() => {
            return Array.from(document.querySelectorAll('a[href*="/browse/epicerie/"]'))
              .map(a => a.href.split('?')[0].replace(/\/$/, ''))
              .filter(h => h.includes('walmart.ca/fr/browse/epicerie/'));
          });
          for (const sr of sousRayons) {
            if (!rayonsSet.has(sr) && listeRayons.length < 120) {
              rayonsSet.add(sr);
              listeRayons.push(sr);
            }
          }
        }

        await page.waitForSelector('a[href*="/ip/"]', { timeout: 12000 }).catch(() => {});
        const nbLiens = await page.locator('a[href*="/ip/"]').count();
        if (nbLiens === 0) break;

        await defilerPageWalmart(page);

        const lotDom = await page.evaluate(() => {
          const cartes = Array.from(document.querySelectorAll('[data-item-id]'));
          const conteneurs = cartes.length > 0 ? cartes : Array.from(new Set(
            Array.from(document.querySelectorAll('a[href*="/ip/"]'))
              .map(a => a.closest('div[role="group"], li, section, div'))
              .filter(Boolean)
          ));

          const resultats = [];
          for (const carte of conteneurs) {
            const titreEl = carte.querySelector('[data-automation-id="product-title"], span[data-automation-id="product-title"]');
            const liens = Array.from(carte.querySelectorAll('a[href*="/ip/"]'));
            const lienAvecTexte = liens.find(l => (l.innerText || '').trim().length >= 3);
            const titre = (titreEl?.innerText || lienAvecTexte?.innerText || '')
              .replace(/&nbsp;/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();

            if (!titre || titre.length < 3) continue;

            const texte = carte.innerText || '';
            if (/vendu et expédié par(?!\s*walmart)/i.test(texte)) continue;

            const prixMatch = texte.match(/(\d+[.,]\d{2})\s*\$|\$\s*(\d+[.,]\d{2})/);
            const prixActuelTxt = prixMatch ? (prixMatch[1] || prixMatch[2]) : '';
            if (!prixActuelTxt) continue;

            // Extraction du SKU Walmart
            let sku = carte.getAttribute('data-item-id') || '';
            if (!sku && liens[0]) {
              const href = (liens[0].getAttribute('href') || '').split('?')[0].replace(/\/$/, '');
              const matchSku = href.match(/\/([A-Z0-9]+)$/i);
              if (matchSku) sku = matchSku[1];
            }

            const lignes = texte.split('\n').map(l => l.trim()).filter(Boolean);
            const prixRegTxt = lignes.find(l => /était|was|\d+[.,]\d{2}\s*\$/i.test(l) && !l.includes(prixActuelTxt) && !l.includes('/')) || '';
            const prixUnitaire = lignes.find(l => /\d+[.,]\d{2}\s*(\$|¢)\s*\/\s*\d+/i.test(l)) || '';

            // Vraie photo du produit (ignore les icônes .svg)
            let image = '';
            const imgs = Array.from(carte.querySelectorAll('img'));
            for (const imgEl of imgs) {
              const url = imgEl.src || imgEl.getAttribute('data-src') || '';
              if (url.startsWith('http') && !/icon|badge|\.svg(\?|$)/i.test(url)) {
                image = url;
                break;
              }
            }

            resultats.push({
              sku,
              nomComplet: titre,
              prixActuelTxt,
              prixRegTxt,
              prixUnitaire,
              image
            });
          }
          return resultats;
        });

        let enregistres = 0;
        for (const p of lotDom) {
          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!prix || prix < 0.25 || prix > 120) continue;

          const cle = p.nomComplet.toLowerCase();
          const cleVu = p.sku || cle;
          if (vusDansRayon.has(cleVu)) continue;
          vusDansRayon.add(cleVu);

          const prixReg = nettoyerPrix(p.prixRegTxt);
          if (!catalogue[cle]) catalogue[cle] = { offres: {} };
          catalogue[cle].offres['Walmart'] = {
            nom: p.nomComplet,
            sku: p.sku || '',
            prix,
            prixRegulier: prixReg || prix,
            enSpecial: Boolean(prixReg && prixReg > prix),
            prixUnitaire: p.prixUnitaire,
            image: p.image,
            rayon: nomRayon,
            maj: new Date().toISOString().split('T')[0]
          };
          enregistres++;
          totalArticlesWm++;
        }

        fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
        console.log(`   Page ${numPage} : +${enregistres} nouveaux produits Walmart (Cumul : ${totalArticlesWm})`);
        if (enregistres === 0) break;
      }
    } catch (err) {
      console.log(`   ⚠️ Rayon ${nomRayon} ignoré (${err.message.split('\n')[0]})`);
    }
  }

  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n🌙 Walmart terminé ! ${totalArticlesWm} articles enregistrés. Total catalogue : ${Object.keys(catalogue).length}`);
})();