const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const FICHIER_PROGRESSION = path.join(__dirname, 'maxi_progression.json');
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_natif');
const URL_ACCUEIL_MAXI = 'https://www.maxi.ca/fr/';

// Rayons essentiels de secours si le menu d'accueil ne retourne pas assez de liens
const RAYONS_ESSENTIELS_MAXI = [
  'https://www.maxi.ca/fr/epicerie/fruits-et-legumes/c/28000',
  'https://www.maxi.ca/fr/epicerie/produits-laitiers-et-oeufs/c/28003',
  'https://www.maxi.ca/fr/epicerie/viandes/c/27998',
  'https://www.maxi.ca/fr/epicerie/boulangerie/c/28002',
  'https://www.maxi.ca/fr/epicerie/garde-manger/c/28006',
  'https://www.maxi.ca/fr/epicerie/boissons/c/28004',
  'https://www.maxi.ca/fr/epicerie/surgeles/c/28005',
  'https://www.maxi.ca/fr/epicerie/poissons-et-fruits-de-mer/c/27999',
  'https://www.maxi.ca/fr/epicerie/charcuterie/c/28001',
  'https://www.maxi.ca/fr/epicerie/collations-et-friandises/c/57024',
  'https://www.maxi.ca/fr/maison-et-cuisine/articles-menagers/c/28008'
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

function chargerProgression() {
  const aujourdhui = new Date().toISOString().split('T')[0];
  try {
    const p = JSON.parse(fs.readFileSync(FICHIER_PROGRESSION, 'utf-8'));
    if (p.date === aujourdhui && Array.isArray(p.rayonsFaits)) return p;
  } catch {}
  return { date: aujourdhui, rayonsFaits: [] };
}

function sauvegarderProgression(prog) {
  fs.writeFileSync(FICHIER_PROGRESSION, JSON.stringify(prog, null, 2));
}

function nettoyerAnciennesEntreesSalesMaxi(catalogue) {
  let supprimees = 0;
  for (const [cle, val] of Object.entries(catalogue)) {
    if (!val?.offres?.Maxi) continue;
    const estSale = /(pr[eé]par[eé] au (?:canada|qu[eé]bec)|sponsoris[eé]|prix fous|\$\s*\/\s*100\s*g|\$\s*\/\s*100\s*ml)/i.test(cle);
    if (estSale) {
      delete val.offres.Maxi;
      if (Object.keys(val.offres).length === 0) {
        delete catalogue[cle];
      }
      supprimees++;
    }
  }
  if (supprimees > 0) {
    console.log(`🧹 ${supprimees} anciennes entrées Maxi mal formatées nettoyées.`);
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

async function estAccessDenied(page) {
  const titre = (await page.title().catch(() => '')).toLowerCase();
  if (titre.includes('access denied') || titre.includes('accès refusé')) return true;
  const corps = (await page.locator('body').innerText().catch(() => '')).slice(0, 300).toLowerCase();
  return corps.includes('access denied') || corps.includes("you don't have permission");
}

(async () => {
  const chromePath = trouverChrome();
  if (!chromePath) {
    console.log('❌ Google Chrome introuvable sur ce PC.');
    return;
  }

  const catalogue = chargerCatalogue();
  nettoyerAnciennesEntreesSalesMaxi(catalogue);
  const progression = chargerProgression();
  const dejaFaits = new Set(progression.rayonsFaits);

  const processusChrome = spawn(chromePath, [
    '--remote-debugging-port=9222',
    `--user-data-dir=${DOSSIER_PROFIL}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--start-maximized',
    URL_ACCUEIL_MAXI
  ], { detached: true, stdio: 'ignore' });

  console.log('🚀 Lancement de Google Chrome natif (mode discret) sur Maxi...');
  await pauseAleatoire(5000, 6500);

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  const pageAccueil = context.pages()[0] || await context.newPage();

  let liensRayons = [];
  try {
    await pageAccueil.waitForTimeout(4500);
    if (await estAccessDenied(pageAccueil)) {
      console.log('🛑 Maxi affiche encore Access Denied. Attends 10-15 minutes avant de relancer.');
      await browser.close();
      try { process.kill(processusChrome.pid); } catch {}
      return;
    }

    liensRayons = await pageAccueil.evaluate(() => {
      const ancres = Array.from(document.querySelectorAll('a[href*="/c/"]'));
      const urls = new Set();
      for (const a of ancres) {
        const href = a.href.split('?')[0].replace(/\/$/, '');
        if (
          href.includes('maxi.ca/fr/') &&
          !href.includes('/c/27985') &&
          !href.includes('/promotions') &&
          !href.includes('/circulaire')
        ) {
          urls.add(href);
        }
      }
      return Array.from(urls);
    });
  } catch (err) {
    console.log(`⚠️ Erreur accueil Maxi : ${err.message.split('\n')[0]}`);
  }

  // Fusionner avec les rayons essentiels pour ne rien manquer
  const setRayons = new Set([...RAYONS_ESSENTIELS_MAXI, ...liensRayons]);
  liensRayons = Array.from(setRayons);

  const restants = liensRayons.filter(u => !dejaFaits.has(u));
  console.log(`📂 ${liensRayons.length} rayons totaux chez Maxi (${restants.length} restants à faire aujourd'hui).`);

  const skusVusGlobal = new Set();
  let compteurMaxi = 0;
  let pagesTraitees = 0;
  let blocagesConsecutifs = 0;

  let pageRayon = await context.newPage();

  for (const urlRayon of restants) {
    if (blocagesConsecutifs >= 5) {
      console.log('🛑 Trop de blocages Access Denied consécutifs : arrêt propre. Relance plus tard pour reprendre exactement ici !');
      break;
    }

    const nomRayon = decodeURIComponent(urlRayon.split('/fr/')[1]?.split('/c/')[0] || 'rayon');
    const skusVusRayon = new Set();
    let rayonComplete = true;

    try {
      for (let pageNum = 1; pageNum <= 80; pageNum++) {
        pagesTraitees++;
        if (pagesTraitees % 15 === 0) {
          console.log('   ⏳ Pause discrétion (45s) pour éviter Access Denied...');
          await pauseAleatoire(42000, 50000);
        }

        const urlPage = pageNum === 1 ? urlRayon : `${urlRayon}?page=${pageNum}`;
        await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 35000 });

        if (await estAccessDenied(pageRayon)) {
          blocagesConsecutifs++;
          console.log(`   🛑 Access Denied sur ${nomRayon} (page ${pageNum}) ! Pause refroidissement 2 min...`);
          await pauseAleatoire(115000, 130000);

          await pageRayon.close().catch(() => {});
          pageRayon = await context.newPage();
          await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 35000 });

          if (await estAccessDenied(pageRayon)) {
            console.log('   ⚠️ Toujours bloqué sur ce rayon, on le garde pour la prochaine passe...');
            rayonComplete = false;
            break;
          }
        }
        blocagesConsecutifs = 0;

        await pageRayon.waitForFunction(
          () => document.querySelectorAll('a[href*="/p/"]').length >= 6,
          { timeout: 10000 }
        ).catch(() => {});
        await pauseAleatoire(2200, 3200);

        await pageRayon.evaluate(async () => {
          for (let y = 0; y <= document.body.scrollHeight; y += 700) {
            window.scrollTo(0, y);
            await new Promise(r => setTimeout(r, 150));
          }
        });
        await pauseAleatoire(800, 1200);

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

        if (produits.length === 0 && pageNum > 1) {
          console.log(`   • Maxi / ${nomRayon} : fin (page ${pageNum} vide)`);
          break;
        }

        let nouveauxDansRayon = 0;
        let ajoutesPage = 0;

        for (const p of produits) {
          if (p.sku && skusVusRayon.has(p.sku)) continue;
          if (p.sku) skusVusRayon.add(p.sku);
          nouveauxDansRayon++;

          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!p.titre || !prix || prix < 0.25) continue;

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
          catalogue[cle].offres['Maxi'] = {
            nom: nomComplet,
            marque: p.marque || '',
            format: format || '',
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
            compteurMaxi++;
          }
          ajoutesPage++;
        }

        console.log(`   • Maxi / ${nomRayon} (page ${pageNum}) : ${ajoutesPage} produits`);

        // Sauvegarde régulière toutes les 5 pages pour ne rien perdre si blocage
        if (pageNum % 5 === 0) {
          fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
        }

        if (pageNum > 1 && (nouveauxDansRayon === 0 || ajoutesPage === 0)) break;
        await pauseAleatoire(6000, 10000);
      }
    } catch (err) {
      rayonComplete = false;
      console.log(`   ⚠️ Rayon ${nomRayon} ignoré (${err.message.split('\n')[0]})`);
    }

    fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
    if (rayonComplete) {
      progression.rayonsFaits.push(urlRayon);
      sauvegarderProgression(progression);
    }
  }

  await pageRayon.close().catch(() => {});
  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n✅ Maxi terminé : ${compteurMaxi} nouveaux articles enregistrés. Total catalogue : ${Object.keys(catalogue).length}`);
})();