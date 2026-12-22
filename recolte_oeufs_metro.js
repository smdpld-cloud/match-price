const { chromium } = require('playwright');
const fs = require('fs');

const FICHIER_CATALOGUE = 'catalogue.json';
const RECHERCHES = [
  { banniere: 'Metro', url: 'https://www.metro.ca/epicerie-en-ligne/recherche?filter=oeufs+12&from=1' },
  { banniere: 'Metro', url: 'https://www.metro.ca/epicerie-en-ligne/recherche?filter=oeufs+gros&from=1' },
  { banniere: 'Super C', url: 'https://www.superc.ca/recherche?filter=oeufs+12&from=1' },
  { banniere: 'Super C', url: 'https://www.superc.ca/recherche?filter=oeufs+gros&from=1' }
];

function nettoyerPrix(t) {
  if (!t) return null;
  const m = t.replace(',', '.').match(/(\d+\.\d{2})/);
  return m ? parseFloat(m[1]) : null;
}

(async () => {
  const catalogue = fs.existsSync(FICHIER_CATALOGUE) ? JSON.parse(fs.readFileSync(FICHIER_CATALOGUE, 'utf8')) : {};
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.newPage();

  for (const req of RECHERCHES) {
    console.log(`🔎 Recherche ${req.banniere} : ${req.url}`);
    await page.goto(req.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await new Promise(r => setTimeout(r, 4000));
    await page.waitForSelector('.default-product-tile, .product-tile', { timeout: 8000 }).catch(() => {});

    const produits = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('.default-product-tile, .product-tile')).map(c => {
        const marque = c.querySelector('.head__brand, .product-brand')?.innerText?.trim() || '';
        const titre = c.querySelector('.head__title, .product-name')?.innerText?.trim() || '';
        const format = c.querySelector('.head__unit-details, .product-unit')?.innerText?.trim() || '';
        const prixActuelTxt = c.querySelector('.pricing__sale-price, .price-update')?.innerText?.trim() || '';
        const prixRegTxt = c.querySelector('.pricing__before-price, .before-price')?.innerText?.trim() || '';
        const prixUnitaire = c.querySelector('.pricing__secondary-price, .unit-price')?.innerText?.trim() || '';
        const img = c.querySelector('picture img, img')?.getAttribute('data-src') || c.querySelector('picture img, img')?.getAttribute('src') || '';
        const parties = [];
        if (marque && !titre.toLowerCase().includes(marque.toLowerCase())) parties.push(marque);
        if (titre) parties.push(titre);
        if (format && !titre.toLowerCase().includes(format.toLowerCase())) parties.push(format);
        return {
          nomComplet: parties.join(' ').replace(/\s+/g, ' ').trim(),
          prixActuelTxt, prixRegTxt, prixUnitaire,
          image: img.startsWith('http') ? img : ''
        };
      });
    });

    let ajouts = 0;
    for (const p of produits) {
      const prix = nettoyerPrix(p.prixActuelTxt);
      if (!p.nomComplet || !prix || prix < 0.25) continue;
      const prixReg = nettoyerPrix(p.prixRegTxt);
      const cle = p.nomComplet.toLowerCase();
      if (!catalogue[cle]) catalogue[cle] = { offres: {} };
      catalogue[cle].offres[req.banniere] = {
        nom: p.nomComplet,
        prix,
        prixRegulier: prixReg || prix,
        enSpecial: Boolean(prixReg && prixReg > prix),
        prixUnitaire: p.prixUnitaire,
        image: p.image,
        rayon: 'oeufs',
        maj: new Date().toISOString().split('T')[0]
      };
      ajouts++;
    }
    console.log(`   ✅ ${ajouts} produits enregistrés pour ${req.banniere}`);
  }

  fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
  console.log('💾 catalogue.json sauvegardé !');
  process.exit(0);
})();
