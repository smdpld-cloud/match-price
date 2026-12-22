const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_costco');
const CODE_POSTAL_CIBLE = 'J7Y 0G7'; // Saint-Jérôme (Laurentides)

const RECHERCHES_EPICERIE_COSTCO = [
  'kirkland signature', 'epicerie', 'biologique',
  'cafe', 'capsules cafe', 'the', 'matcha',
  'eau petillante', 'eau source', 'jus', 'boissons', 'kombucha', 'boisson energisante',
  'lait', 'lait amande', 'lait avoine', 'boisson soya',
  'noix', 'amandes', 'cajou', 'pistaches', 'pacanes', 'arachides',
  'fruits seches', 'canneberges', 'raisins secs',
  'collations', 'barres tendres', 'barres proteinees', 'proteine',
  'chocolat', 'bonbons', 'biscuits', 'craquelins', 'croustilles', 'mais souffle',
  'cereales', 'gruau', 'avoine', 'granola',
  'sirop erable', 'miel', 'confiture', 'beurre arachide', 'tartinade',
  'huile olive', 'huile avocat', 'huile coco', 'vinaigre', 'olives',
  'sauce', 'sauce tomate', 'pesto', 'mayonnaise', 'moutarde', 'ketchup', 'vinaigrette', 'sauce soya',
  'epices', 'assaisonnements', 'sel', 'poivre', 'ail',
  'pates', 'riz', 'quinoa', 'farine', 'sucre',
  'conserves', 'haricots', 'pois chiches', 'soupe', 'bouillon',
  'pain', 'bagels', 'tortillas', 'croissants', 'muffins', 'patisserie',
  'poulet', 'boeuf', 'porc', 'bacon', 'saucisses', 'charcuterie',
  'saumon', 'thon', 'crevettes', 'sardines', 'fruits de mer',
  'fromage', 'yogourt', 'beurre', 'creme', 'oeufs',
  'surgeles', 'fruits surgeles', 'legumes surgeles', 'pizza', 'creme glacee'
];

const RECHERCHES_COSTCO_FRAIS = [
  'fruits', 'legumes', 'lait', 'oeufs', 'fromage', 'yogourt', 'beurre',
  'poulet', 'boeuf', 'porc', 'saumon', 'pain', 'kirkland'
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
  const propre = String(texte).replace(/[\s\u00a0]/g, '').replace(',', '.');
  const match = propre.match(/(\d+\.\d{2})/);
  return match ? parseFloat(match[1]) : null;
}

function pauseAleatoire(minMs, maxMs) {
  const delai = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, delai));
}

async function defilerPageCostco(page) {
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => window.scrollBy({ top: window.innerHeight * 1.4, behavior: 'smooth' }));
    await pauseAleatoire(400, 650);
  }
}

async function lireProduitsPage(page) {
  await defilerPageCostco(page);

  return await page.evaluate(() => {
    const cartesVues = new Set();
    const liste = [];
    const ancres = Array.from(document.querySelectorAll('a[href*=".product."], a[href*="/p/"], a[href*="/products/"], button'));

    for (const el of ancres) {
      const txtEl = (el.innerText || '').trim();
      const href = el.getAttribute('href') || '';
      if (!/ajouter au panier|add to cart|ajouter|comparer/i.test(txtEl) && !href.includes('.product.') && !href.includes('/p/') && !href.includes('/products/')) {
        continue;
      }

      let carte = el.parentElement;
      for (let k = 0; k < 8 && carte; k++) {
        const txt = carte.innerText || '';
        const nbPrix = (txt.match(/\d+[.,]\d{2}\s*\$/g) || []).length;
        const nbComparer = (txt.match(/comparer les produits/gi) || []).length;
        if (nbComparer > 1 || nbPrix > 3) {
          carte = null;
          break;
        }
        if (nbPrix >= 1 && txt.length > 20 && carte.querySelector('img')) break;
        carte = carte.parentElement;
      }

      if (!carte || cartesVues.has(carte)) continue;
      cartesVues.add(carte);

      const lignes = (carte.innerText || '')
        .split('\n')
        .map(l => l.replace(/\u00a0/g, ' ').trim())
        .filter(Boolean);

      const prixActuelTxt = lignes.find(l => /^\d+[.,]\d{2}\s*\$/.test(l)) || '';
      if (!prixActuelTxt) continue;

      const ligneEtait = lignes.find(l => /était\s*\d+[.,]\d{2}\s*\$/i.test(l)) || '';

      const liens = Array.from(carte.querySelectorAll('a[href]'));
      const liensTitres = liens
        .map(a => (a.innerText || a.getAttribute('title') || '').replace(/\s+/g, ' ').trim())
        .filter(t => t.length > 5 && !/comparer|livraison|entrepôt|ajouter|en ligne|voir|étoile/i.test(t) && !/^\d+[.,]\d{2}\s*\$/.test(t));

      const nomComplet = liensTitres[0] || lignes.find(l =>
        l.length > 7 &&
        !l.includes('$') &&
        !/comparer|livraison|entrepôt|en ligne|ajouter|après|économie|rabais|était|en stock|\(\d+\)/i.test(l)
      ) || '';

      if (!nomComplet) continue;

      // Extraction du SKU Costco (Costco.ca ou SameDay)
      let sku = '';
      for (const a of liens) {
        const h = a.getAttribute('href') || '';
        const m = h.match(/\.product\.(\d+)|\/p\/([a-z0-9_-]+)|\/products\/(\d+)/i);
        if (m) {
          sku = m[1] || m[2] || m[3] || '';
          break;
        }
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

      liste.push({
        sku,
        nomComplet,
        prixActuelTxt,
        prixRegTxt: ligneEtait,
        enSpecial: Boolean(ligneEtait) || /économie|rabais|après/i.test(carte.innerText || ''),
        image
      });
    }
    return liste;
  });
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
    '--start-maximized',
    'https://www.costco.ca/?langId=-25'
  ], { detached: true, stdio: 'ignore' });

  console.log(`🌙 Démarrage du robot Costco complet (Garde-manger + Frais ${CODE_POSTAL_CIBLE})...`);
  await pauseAleatoire(6000, 8000);

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.newPage();

  const btnCookies = page.locator('#onetrust-accept-btn-handler, button:has-text("Accepter tous les témoins")').first();
  if (await btnCookies.isVisible().catch(() => false)) {
    await btnCookies.click({ force: true }).catch(() => {});
    await pauseAleatoire(1500, 2500);
  }

  let totalArticlesCostco = 0;

  // PARTIE 1 : Costco.ca Garde-manger & Surgelés (pagination par URL directe)
  for (let i = 0; i < RECHERCHES_EPICERIE_COSTCO.length; i++) {
    const motCle = RECHERCHES_EPICERIE_COSTCO[i];
    const vusDansRecherche = new Set();
    console.log(`\n👉 [${i + 1}/${RECHERCHES_EPICERIE_COSTCO.length}] Costco.ca : "${motCle}"`);

    try {
      for (let numPage = 1; numPage <= 5; numPage++) {
        const urlPage = `https://www.costco.ca/s?langId=-25&keyword=${encodeURIComponent(motCle)}&currentPage=${numPage}&pageSize=96`;
        await page.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await pauseAleatoire(3500, 5000);

        const titrePage = (await page.title().catch(() => '')).toLowerCase();
        if (titrePage.includes('access denied')) {
          console.log('   🛑 Blocage temporaire Costco : refroidissement 90s...');
          await pauseAleatoire(85000, 95000);
          break;
        }

        const produits = await lireProduitsPage(page);
        let enregistres = 0;

        for (const p of produits) {
          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!prix || prix < 1.50 || prix > 250) continue;

          const cle = p.nomComplet.toLowerCase();
          const cleVu = p.sku || cle;
          if (vusDansRecherche.has(cleVu)) continue;
          vusDansRecherche.add(cleVu);

          const prixReg = nettoyerPrix(p.prixRegTxt);
          if (!catalogue[cle]) catalogue[cle] = { offres: {} };
          catalogue[cle].offres['Costco'] = {
            nom: p.nomComplet,
            sku: p.sku || '',
            prix,
            prixRegulier: prixReg || prix,
            enSpecial: p.enSpecial,
            prixUnitaire: '',
            image: p.image,
            rayon: motCle,
            maj: new Date().toISOString().split('T')[0]
          };
          enregistres++;
          totalArticlesCostco++;
        }

        fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
        console.log(`   Page ${numPage} : +${enregistres} produits Costco (Cumul : ${totalArticlesCostco})`);
        if (enregistres === 0) break;
      }
    } catch (err) {
      console.log(`   ⚠️ Recherche "${motCle}" ignorée (${err.message.split('\n')[0]})`);
    }
  }

  // PARTIE 2 : Costco Même Jour (Produits frais / viandes / lait / fruits entrepôt Saint-Jérôme)
  console.log(`\n🥩 Ouverture de Costco Même Jour (Frais entrepôt ${CODE_POSTAL_CIBLE})...`);
  try {
    await page.goto('https://sameday.costco.ca/?lang=fr', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await pauseAleatoire(4500, 6500);

    const champPostalSameday = page.locator('input[placeholder*="postal" i], input[aria-label*="postal" i], input[name*="postal" i]').first();
    if (await champPostalSameday.isVisible({ timeout: 5000 }).catch(() => false)) {
      await champPostalSameday.fill(CODE_POSTAL_CIBLE);
      await page.keyboard.press('Enter');
      await pauseAleatoire(3500, 5000);
    }

    for (let j = 0; j < RECHERCHES_COSTCO_FRAIS.length; j++) {
      const motFrais = RECHERCHES_COSTCO_FRAIS[j];
      console.log(`👉 [Frais ${j + 1}/${RECHERCHES_COSTCO_FRAIS.length}] Costco Même Jour : "${motFrais}"`);

      await page.goto(`https://sameday.costco.ca/store/costco-canada/s?k=${encodeURIComponent(motFrais)}`, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await pauseAleatoire(4000, 6000);

      const produitsFrais = await lireProduitsPage(page);
      let enregFrais = 0;

      for (const p of produitsFrais) {
        const prix = nettoyerPrix(p.prixActuelTxt);
        if (!prix || prix < 1.50 || prix > 250) continue;

        const cle = p.nomComplet.toLowerCase();
        const prixReg = nettoyerPrix(p.prixRegTxt);
        if (!catalogue[cle]) catalogue[cle] = { offres: {} };
        catalogue[cle].offres['Costco'] = {
          nom: p.nomComplet,
          sku: p.sku || '',
          prix,
          prixRegulier: prixReg || prix,
          enSpecial: p.enSpecial,
          prixUnitaire: '',
          image: p.image,
          rayon: motFrais,
          maj: new Date().toISOString().split('T')[0]
        };
        enregFrais++;
        totalArticlesCostco++;
      }
      fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
      console.log(`   +${enregFrais} produits frais Costco sauvegardés (Cumul : ${totalArticlesCostco})`);
    }
  } catch (err) {
    console.log(`ℹ️ Section Costco Même Jour ignorée (${err.message.split('\n')[0]})`);
  }

  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n🌙 Costco (${CODE_POSTAL_CIBLE}) terminé ! ${totalArticlesCostco} articles enregistrés. Total catalogue : ${Object.keys(catalogue).length}`);
})();