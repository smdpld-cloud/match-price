const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_provigo');

const RAYONS_PROVIGO = [
  'https://www.provigo.ca/fr/alimentation/fruits-et-legumes/c/28000',
  'https://www.provigo.ca/fr/alimentation/produits-laitiers-et-oeufs/c/28003',
  'https://www.provigo.ca/fr/alimentation/viande/c/27998',
  'https://www.provigo.ca/fr/alimentation/poissons-et-fruits-de-mer/c/27999',
  'https://www.provigo.ca/fr/alimentation/charcuterie/c/28001',
  'https://www.provigo.ca/fr/alimentation/boulangerie/c/28002',
  'https://www.provigo.ca/fr/alimentation/garde-manger/c/28006',
  'https://www.provigo.ca/fr/alimentation/surgeles/c/28005',
  'https://www.provigo.ca/fr/alimentation/boissons/c/28004',
  'https://www.provigo.ca/fr/alimentation/aliments-naturels-et-biologiques/c/29601',
  'https://www.provigo.ca/fr/alimentation/plats-prepares/c/28007'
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

// Nettoie les anciennes entrées Provigo mal formatées sans toucher aux autres magasins
function nettoyerAnciennesEntreesSalesProvigo(catalogue) {
  let supprimees = 0;
  for (const [cle, val] of Object.entries(catalogue)) {
    if (!val?.offres?.Provigo) continue;
    const estSale = /(pr[eé]par[eé] au canada|sponsoris[eé]|prix fous|\$\s*\/\s*100g)/i.test(cle);
    if (estSale) {
      delete val.offres.Provigo;
      if (Object.keys(val.offres).length === 0) {
        delete catalogue[cle];
      }
      supprimees++;
    }
  }
  if (supprimees > 0) {
    console.log(`🧹 ${supprimees} anciennes entrées Provigo mal formatées nettoyées.`);
  }
}

function nettoyerPrix(texte) {
  if (!texte) return null;
  const match = String(texte).replace(/\s+/g, '').replace(',', '.').match(/(\d+\.\d{2})/);
  return match ? parseFloat(match[1]) : null;
}

function nettoyerFormat(texte) {
  if (!texte) return '';
  return String(texte)
    .split(',')[0]
    .replace(/\d+[.,]\d{2}\s*\$\s*\/.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairePrixUnitaire(texte) {
  if (!texte) return '';
  const match = String(texte).match(/(\d+[.,]\d{2}\s*\$\s*\/[^\n,]+)/i);
  return match ? match[1].replace(/\s+/g, ' ').trim() : '';
}

function pauseAleatoire(minMs, maxMs) {
  const delai = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, delai));
}

async function defilerEtCharger(page) {
  await page.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += 700) {
      window.scrollTo(0, y);
      await new Promise(r => setTimeout(r, 120));
    }
  });
  await pauseAleatoire(600, 1000);
}

(async () => {
  const chromePath = trouverChrome();
  if (!chromePath) {
    console.log('❌ Google Chrome introuvable sur ce PC.');
    return;
  }

  const catalogue = chargerCatalogue();
  nettoyerAnciennesEntreesSalesProvigo(catalogue);

  const processusChrome = spawn(chromePath, [
    '--remote-debugging-port=9222',
    `--user-data-dir=${DOSSIER_PROFIL}`,
    '--no-first-run',
    '--no-default-browser-check',
    RAYONS_PROVIGO[0]
  ], { detached: true, stdio: 'ignore' });

  console.log('🚀 Lancement de Google Chrome sur Provigo (11 grands rayons, jusqu’à 45 pages/rayon)...');
  await new Promise(r => setTimeout(r, 5000));

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  const skusVusGlobal = new Set();
  let compteurProvigo = 0;

  for (const urlRayon of RAYONS_PROVIGO) {
    const nomRayon = decodeURIComponent(urlRayon.split('/alimentation/')[1]?.split('/c/')[0] || 'rayon');
    const pageRayon = await context.newPage();
    const skusVusRayon = new Set();

    try {
      for (let pageNum = 1; pageNum <= 80; pageNum++) {
        const urlPage = pageNum === 1 ? urlRayon : `${urlRayon}?page=${pageNum}`;
        await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await pageRayon.waitForFunction(() => document.querySelectorAll('a[href*="/p/"]').length >= 10, { timeout: 15000 }).catch(() => {});
        await pauseAleatoire(1200, 1800);
        await defilerEtCharger(pageRayon);

        const produits = await pageRayon.evaluate(() => {
          const liensProduits = Array.from(document.querySelectorAll('a[href*="/p/"]'));
          const cartesVues = new Set();
          const liste = [];

          for (const lien of liensProduits) {
            const href = lien.getAttribute('href') || '';
            const skuMatch = href.match(/\/p\/([a-z0-9_-]+)/i);
            const sku = skuMatch ? skuMatch[1] : '';

            const carte = lien.closest('[data-testid*="product"], [class*="product-tile"], [class*="ProductTile"], li, article') || lien.parentElement?.parentElement;
            if (!carte || cartesVues.has(carte)) continue;
            cartesVues.add(carte);

            const marque = (carte.querySelector('[data-testid="product-brand"], [class*="brand"]')?.innerText || '').trim();
            let titre = (carte.querySelector('[data-testid="product-title"]')?.innerText || '').trim();
            const tailleBrute = (carte.querySelector('[data-testid="product-package-size"], [class*="package"], [class*="size"]')?.innerText || '').trim();

            if (!titre) {
              const lignes = (carte.innerText || '')
                .split('\n')
                .map(l => l.trim())
                .filter(l =>
                  l.length > 2 &&
                  !l.includes('$') &&
                  !/^(pr[eé]par[eé] au|sponsoris[eé]|nouveau|prix fous|ajouter|en rupture|limite)/i.test(l)
                );
              titre = lignes.find(l => l !== marque) || lignes[0] || '';
            }

            const prixSale = (carte.querySelector('[data-testid="sale-price"]')?.innerText || '').trim();
            const prixReg = (carte.querySelector('[data-testid="regular-price"]')?.innerText || '').trim();
            const prixWas = (carte.querySelector('[data-testid="was-price"]')?.innerText || '').trim();

            let prixActuelTxt = prixSale || prixReg;
            let prixRegTxt = prixWas || prixReg;

            if (!prixActuelTxt) {
              const lignesPrix = (carte.innerText || '')
                .split('\n')
                .map(l => l.trim())
                .filter(l => /\d+[.,]\d{2}\s*\$|\$\s*\d+[.,]\d{2}/.test(l) && !l.includes('/'));
              prixActuelTxt = lignesPrix[0] || '';
              prixRegTxt = lignesPrix[1] || lignesPrix[0] || '';
            }

            const imgEl = carte.querySelector('[data-testid="product-image"] img, img');
            const img = imgEl?.src || imgEl?.getAttribute('data-src') || '';

            liste.push({
              sku,
              marque,
              titre,
              tailleBrute,
              prixActuelTxt,
              prixRegTxt,
              image: img.startsWith('http') ? img : ''
            });
          }
          return liste;
        });

        if (produits.length === 0) {
          console.log(`   • Provigo / ${nomRayon} : fin (page ${pageNum} vide)`);
          break;
        }

        let nouveauxDansRayon = 0;
        let ajoutesPage = 0;

        for (const p of produits) {
          if (p.sku && skusVusRayon.has(p.sku)) continue;
          if (p.sku) skusVusRayon.add(p.sku);
          nouveauxDansRayon++;

          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!p.titre || !prix || prix < 0.25 || prix > 5000) continue;

          const format = nettoyerFormat(p.tailleBrute);
          const prixUnitaire = extrairePrixUnitaire(p.tailleBrute);

          const titreLower = p.titre.toLowerCase();
          const parties = [];
          if (p.marque && !titreLower.includes(p.marque.toLowerCase())) parties.push(p.marque);
          parties.push(p.titre);
          if (format && !titreLower.includes(format.toLowerCase())) parties.push(format);

          const nomComplet = parties
            .join(' ')
            .replace(/\b(pr[eé]par[eé] au canada|pr[eé]par[eé] au qu[eé]bec|sponsoris[eé]|nouveau|prix fous du mois)\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim();

          if (!nomComplet) continue;

          const prixRegulier = nettoyerPrix(p.prixRegTxt);
          const enSpecial = Boolean(prixRegulier && prixRegulier > prix);
          const cle = nomComplet.toLowerCase();

          if (!catalogue[cle]) catalogue[cle] = { offres: {} };
          catalogue[cle].offres['Provigo'] = {
            nom: nomComplet,
            sku: p.sku || '',
            prix,
            prixRegulier: prixRegulier || prix,
            enSpecial,
            prixUnitaire,
            image: p.image,
            rayon: nomRayon,
            maj: new Date().toISOString().split('T')[0]
          };

          if (!p.sku || !skusVusGlobal.has(p.sku)) {
            if (p.sku) skusVusGlobal.add(p.sku);
            compteurProvigo++;
          }
          ajoutesPage++;
        }

        console.log(`   • Provigo / ${nomRayon} (page ${pageNum}) : +${ajoutesPage} nouveaux produits (trouvés sur la page : ${produits.length})`);
        if (nouveauxDansRayon === 0 || ajoutesPage === 0) break;
        await pauseAleatoire(4500, 7500);
      }
    } catch (err) {
      console.log(`   ⚠️ Rayon ${nomRayon} arrêté (${err.message.split('\n')[0]})`);
    } finally {
      await pageRayon.close();
    }

    fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
  }

  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n✅ Provigo terminé : ${compteurProvigo} articles uniques enregistrés. Total catalogue : ${Object.keys(catalogue).length}`);
})();