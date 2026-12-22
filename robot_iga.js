const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_iga');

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
  const match = String(texte).replace(',', '.').match(/(\d+\.\d{2})/);
  return match ? parseFloat(match[1]) : null;
}

function pauseAleatoire(minMs, maxMs) {
  const delai = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, delai));
}

async function cliquerHumain(page, locator) {
  await locator.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  await pauseAleatoire(200, 450);
  const box = await locator.boundingBox().catch(() => null);
  if (box) {
    const cibleX = box.x + box.width * (0.3 + Math.random() * 0.4);
    const cibleY = box.y + box.height * (0.3 + Math.random() * 0.4);
    await page.mouse.move(cibleX, cibleY, { steps: 15 }).catch(() => {});
    await pauseAleatoire(250, 600);
  }
  await locator.click({ timeout: 5000 }).catch(() => {});
}

// Extrait les produits visibles à l'instant T (avant que le défilement virtuel ne les efface)
async function capturerProduitsVisibles(page, mapProduits) {
  const lotDom = await page.evaluate(() => {
    const liens = Array.from(document.querySelectorAll('a[href*="/products/"]'));
    const cartesVues = new Set();
    const resultats = [];
    const badges = ['nouveau', 'en vedette', 'spécial', 'rabais', 'économie', 'meilleur vendeur', 'local', 'offre', 'prix', 'ajouter', 'add'];

    for (const lien of liens) {
      let carte = lien.parentElement;
      for (let k = 0; k < 6 && carte; k++) {
        if (/\d+[.,]\d{2}\s*\$/.test(carte.innerText || '') && carte.querySelectorAll('a[href*="/products/"]').length <= 2) {
          break;
        }
        carte = carte.parentElement;
      }
      if (!carte || cartesVues.has(carte)) continue;
      cartesVues.add(carte);

      const lignes = (carte.innerText || '').split('\n').map(l => l.trim()).filter(Boolean);
      const titre = (lien.innerText || '').trim() ||
        lignes.find(l => l.length > 4 && !badges.includes(l.toLowerCase()) && !l.includes('$') && !l.startsWith('(')) || '';

      const prixLignes = lignes.filter(l =>
        !l.startsWith('(') &&
        !l.includes('/') &&
        !l.toLowerCase().includes('par ') &&
        !l.toLowerCase().includes('per ') &&
        /\d+[.,]\d{2}\s*\$/.test(l)
      );
      if (!titre || titre.length < 3 || prixLignes.length === 0) continue;

      const prixUnitaire = lignes.find(l => /\d+[.,]\d{2}\s*\$\s*(\/|par|per)/i.test(l)) || '';

      // Extraction du SKU IGA/Voilà depuis le lien /products/...
      const href = (lien.getAttribute('href') || '').split('?')[0].replace(/\/$/, '');
      const morceauxUrl = href.split('/').filter(Boolean);
      const idxProd = morceauxUrl.indexOf('products');
      let sku = '';
      if (idxProd !== -1) {
        const apres = morceauxUrl.slice(idxProd + 1).filter(m => m.toLowerCase() !== 'details');
        sku = apres.find(m => /\d/.test(m)) || apres[apres.length - 1] || '';
      }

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
        nomComplet: titre.replace(/\s+/g, ' ').trim(),
        prixActuelTxt: prixLignes[0],
        prixRegTxt: prixLignes.length > 1 ? prixLignes[1] : '',
        prixUnitaire,
        image
      });
    }
    return resultats;
  });

  for (const p of lotDom) {
    const cle = p.nomComplet.toLowerCase();
    if (!mapProduits.has(cle)) {
      mapProduits.set(cle, p);
    }
  }
}

async function defilerEtCapturerTout(page) {
  const mapProduits = new Map();

  // Ouvre la grille complète si un bouton "Voir tout (X)" est présent
  const btnVoirTout = page.locator('a:visible, button:visible').filter({ hasText: /Voir tout|Tout afficher|Afficher tout|See all|View all/i }).first();
  if (await btnVoirTout.isVisible().catch(() => false)) {
    await cliquerHumain(page, btnVoirTout);
    await pauseAleatoire(3000, 4500);
  }

  const x = 250 + Math.floor(Math.random() * 600);
  const y = 200 + Math.floor(Math.random() * 400);
  await page.mouse.move(x, y, { steps: 12 }).catch(() => {});

  await capturerProduitsVisibles(page, mapProduits);

  let hauteurPrec = 0;
  let essaisSansNouveau = 0;

  for (let i = 0; i < 500; i++) {
    const avant = mapProduits.size;

    const hauteur = await page.evaluate(() => {
      window.scrollBy({ top: Math.floor(window.innerHeight * 0.85), behavior: 'smooth' });
      return document.body.scrollHeight;
    });
    await pauseAleatoire(650, 1000);

    // Balaye les carrousels horizontaux visibles à ce niveau de la page
    await page.evaluate(async () => {
      const conteneurs = Array.from(document.querySelectorAll('div, ul, section')).filter(el => {
        const rect = el.getBoundingClientRect();
        return rect.top >= -200 && rect.bottom <= window.innerHeight + 300 &&
          el.scrollWidth > el.clientWidth + 50 && el.querySelectorAll('a[href*="/products/"]').length > 0;
      });
      for (const c of conteneurs) {
        if (c.dataset.balaye === '1') continue;
        c.dataset.balaye = '1';
        for (let pos = 0; pos <= c.scrollWidth; pos += Math.max(300, c.clientWidth * 0.75)) {
          c.scrollTo({ left: pos, behavior: 'instant' });
          await new Promise(r => setTimeout(r, 220));
        }
      }
    });

    await capturerProduitsVisibles(page, mapProduits);

    const btnPlus = page.locator('button:visible').filter({ hasText: /Afficher plus|Voir plus|Load more/i }).first();
    if (await btnPlus.isVisible().catch(() => false)) {
      await cliquerHumain(page, btnPlus);
      await pauseAleatoire(2200, 3200);
      await capturerProduitsVisibles(page, mapProduits);
    }

    if (mapProduits.size === avant) essaisSansNouveau++;
    else essaisSansNouveau = 0;

    const enBas = await page.evaluate(() => (window.innerHeight + window.scrollY) >= document.body.scrollHeight - 150);
    if (enBas && hauteur === hauteurPrec && essaisSansNouveau >= 5) break;
    hauteurPrec = hauteur;
  }

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pauseAleatoire(500, 850);

  return Array.from(mapProduits.values());
}

async function gererAntiRobotAutonome(page, context) {
  const estBloque = async (p) => {
    const titre = (await p.title().catch(() => '')).toLowerCase();
    if (titre.includes('confirm you are human') || titre.includes('humain') || titre.includes('captcha')) return true;
    return await p.locator('#px-captcha, #captcha-container, [id*="captcha" i]').first().isVisible().catch(() => false);
  };

  if (!(await estBloque(page))) return page;

  console.log('\n🛡️ Contrôle PerimeterX détecté : tentative de résolution autonome...');

  const zoneCaptcha = page.locator('#px-captcha, #captcha-container').first();
  const box = await zoneCaptcha.boundingBox().catch(() => null);
  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy, { steps: 18 }).catch(() => {});
    await pauseAleatoire(400, 800);
    await page.mouse.down().catch(() => {});
    await pauseAleatoire(8500, 10000);
    await page.mouse.up().catch(() => {});
    await pauseAleatoire(4000, 6000);
  }

  if (!(await estBloque(page))) {
    console.log('✅ Débloqué automatiquement ! Reprise...\n');
    return page;
  }

  console.log('⏳ Pause de refroidissement (2 min) avant ouverture d\'un onglet neuf...');
  await pauseAleatoire(115000, 130000);

  const nouvellePage = await context.newPage();
  await nouvellePage.goto('https://voila.ca/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await pauseAleatoire(5000, 7000);
  await page.close().catch(() => {});

  while (await estBloque(nouvellePage)) {
    await pauseAleatoire(5000, 8000);
  }
  console.log('✅ Session rétablie ! Reprise de la récolte...\n');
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
    'https://voila.ca/'
  ], { detached: true, stdio: 'ignore' });

  console.log('🌙 Démarrage du robot IGA complet (clics + secours 3e niveau)...');
  await pauseAleatoire(5500, 7000);

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  const pages = context.pages();
  let page = pages.find(p => p.url().includes('voila.ca')) || pages[pages.length - 1] || await context.newPage();

  page = await gererAntiRobotAutonome(page, context);

  const exclus = [
    'cuisine', 'maison', 'papeterie', 'livres', 'accessoires', 'fleurs',
    'kitchen', 'home', 'fetes', 'fêtes', 'f%c3%aates', 'holiday', 'scene', 'scène', 'pass', 'ricardo',
    'vedettes', 'nouveau', 'tendances', 'tous-les-produits', 'all-products',
    'panache', 'compliments', 'farm-boy', 'kim-phat', 'best-buy', 'rachelle', 'pret',
    'circulaire', 'promotions', 'quebec-local'
  ];

  const fileRayons = [];
  const visites = new Set();

  const estUrlValide = (url) => {
    if (!url || visites.has(url) || fileRayons.includes(url)) return false;
    const decode = decodeURIComponent(url).toLowerCase();
    return !exclus.some(mot => decode.includes(mot));
  };

  const ouvrirMenuProduits = async () => {
    const btn = page.locator('button:visible, a:visible').filter({ hasText: /^Produits$|^Products$/i }).first();
    if (await btn.isVisible().catch(() => false)) {
      await cliquerHumain(page, btn);
      await pauseAleatoire(1800, 2600);
    }
  };

  const naviguerVersRayon = async (urlCible) => {
    const morceaux = urlCible.split('/categories/')[1]?.split('/') || [];
    const codeWeb = morceaux.find(m => /^WEB\d+$/i.test(m)) || '';

    if (codeWeb) {
      let lien = page.locator(`a[href*="${codeWeb}"]`).first();
      if ((await lien.count().catch(() => 0)) > 0) {
        await cliquerHumain(page, lien);
        return true;
      }

      const liensAriane = page.locator('nav[aria-label*="breadcrumb" i] a[href*="/categories/"], ol a[href*="/categories/"]');
      const nbAriane = await liensAriane.count().catch(() => 0);
      if (nbAriane > 0) {
        const parentAriane = liensAriane.nth(nbAriane - 1);
        if (await parentAriane.isVisible().catch(() => false)) {
          await cliquerHumain(page, parentAriane);
          await pauseAleatoire(3000, 4500);
          lien = page.locator(`a[href*="${codeWeb}"]`).first();
          if ((await lien.count().catch(() => 0)) > 0) {
            await cliquerHumain(page, lien);
            return true;
          }
        }
      }

      await ouvrirMenuProduits();
      lien = page.locator(`a[href*="${codeWeb}"]:visible`).first();
      if (await lien.isVisible().catch(() => false)) {
        await cliquerHumain(page, lien);
        return true;
      }

      const liensMenu = page.locator('a[href*="/categories/"]:visible');
      const totalMenu = Math.min(await liensMenu.count(), 35);
      for (let m = 0; m < totalMenu; m++) {
        await liensMenu.nth(m).hover({ timeout: 1000, force: true }).catch(() => {});
        await pauseAleatoire(300, 500);
        lien = page.locator(`a[href*="${codeWeb}"]:visible`).first();
        if (await lien.isVisible().catch(() => false)) {
          await cliquerHumain(page, lien);
          return true;
        }
      }
    }

    await page.goto(urlCible, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    return true;
  };

  await ouvrirMenuProduits();

  const liensInitiaux = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('a[href*="/categories/"]'))
      .map(a => decodeURI(a.href.split('?')[0].replace(/\/$/, '')))
      .filter(href => href.includes('voila.ca/categories/') && /\/WEB\d+$/i.test(href));
  });
  for (const l of liensInitiaux) {
    if (estUrlValide(l)) fileRayons.push(l);
  }

  console.log(`📋 ${fileRayons.length} rayons principaux détectés.`);

  let totalArticlesIga = 0;
  let pagesTraitees = 0;

  while (fileRayons.length > 0) {
    const urlRayon = fileRayons.shift();
    if (visites.has(urlRayon)) continue;
    visites.add(urlRayon);

    const morceaux = urlRayon.split('/categories/')[1]?.split('/') || [];
    const nomRayon = decodeURIComponent(morceaux.filter(m => !/^WEB\d+$/i.test(m)).join(' / ')) || 'rayon';

    console.log(`\n👉 [${visites.size}/${visites.size + fileRayons.length}] ${nomRayon}`);

    try {
      pagesTraitees++;
      if (pagesTraitees % 15 === 0) {
        console.log('   ⏳ Pause discrétion (60s) pour rester sous le radar...');
        await pauseAleatoire(55000, 65000);
      }

      await naviguerVersRayon(urlRayon);
      await pauseAleatoire(5000, 8000);
      page = await gererAntiRobotAutonome(page, context);

      const liensSurPage = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('a[href*="/categories/"]'))
          .map(a => decodeURI(a.href.split('?')[0].replace(/\/$/, '')))
          .filter(href => href.includes('voila.ca/categories/') && /\/WEB\d+$/i.test(href));
      });

      const nouveauxEnfants = [];
      for (const lien of liensSurPage) {
        if (estUrlValide(lien) && !nouveauxEnfants.includes(lien)) {
          nouveauxEnfants.push(lien);
        }
      }
      if (nouveauxEnfants.length > 0) {
        fileRayons.unshift(...nouveauxEnfants);
        console.log(`   ↳ ${nouveauxEnfants.length} sous-rayons placés en priorité (file : ${fileRayons.length})`);
      }

      await page.waitForSelector('a[href*="/products/"]', { timeout: 6000 }).catch(() => {});
      const nbLiens = await page.locator('a[href*="/products/"]').count();

      if (nbLiens > 0) {
        const lotDom = await defilerEtCapturerTout(page);

        let enregistres = 0;
        for (const p of lotDom) {
          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!prix || prix < 0.25) continue;
          const prixReg = nettoyerPrix(p.prixRegTxt);
          const cle = p.nomComplet.toLowerCase();

          if (!catalogue[cle]) catalogue[cle] = { offres: {} };
          catalogue[cle].offres['IGA'] = {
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
          totalArticlesIga++;
        }

        fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
        console.log(`   ✅ ${enregistres} articles sauvegardés (Cumul : ${totalArticlesIga})`);
      }
    } catch (err) {
      console.log(`   ⚠️ ${nomRayon} ignoré (${err.message.split('\n')[0]})`);
    }
  }

  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n🌙 Terminé ! ${totalArticlesIga} articles IGA traités. Total catalogue : ${Object.keys(catalogue).length}`);
})();