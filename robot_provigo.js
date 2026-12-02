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

function nettoyerPrix(texte) {
  if (!texte) return null;
  const match = texte.replace(',', '.').match(/(\d+\.\d{2})/);
  return match ? parseFloat(match[1]) : null;
}

function pauseAleatoire(minMs, maxMs) {
  const delai = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, delai));
}

async function defilerEtCharger(page) {
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => window.scrollBy(0, window.innerHeight * 1.5));
    await pauseAleatoire(650, 1000);
  }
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
    RAYONS_PROVIGO[0]
  ], { detached: true, stdio: 'ignore' });

  console.log('🚀 Lancement de Google Chrome sur Provigo (11 grands rayons, jusqu’à 45 pages/rayon)...');
  await new Promise(r => setTimeout(r, 5000));

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  let compteurProvigo = 0;

  for (const urlRayon of RAYONS_PROVIGO) {
    const nomRayon = decodeURIComponent(urlRayon.split('/alimentation/')[1]?.split('/c/')[0] || 'rayon');
    const pageRayon = await context.newPage();
    const titresDejaVusRayon = new Set();

    try {
      for (let pageNum = 1; pageNum <= 45; pageNum++) {
        const urlPage = pageNum === 1 ? urlRayon : `${urlRayon}?page=${pageNum}`;
        await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await pageRayon.waitForSelector('a[href*="/p/"]', { timeout: 12000 }).catch(() => {});
        await defilerEtCharger(pageRayon);

        const produits = await pageRayon.evaluate(() => {
          const liensProduits = Array.from(document.querySelectorAll('a[href*="/p/"]'));
          const vus = new Set();
          const liste = [];

          for (const lien of liensProduits) {
            const carte = lien.closest('[data-testid*="product"], [class*="product-tile"], [class*="ProductTile"], li, article') || lien.parentElement?.parentElement;
            if (!carte || vus.has(carte)) continue;
            vus.add(carte);

            const lignes = (carte.innerText || '')
              .split('\n')
              .map(l => l.trim())
              .filter(Boolean);

            const prixLignes = lignes.filter(l => /\d+[.,]\d{2}\s*\$/.test(l) && !l.includes('/'));
            if (prixLignes.length === 0) continue;

            const prixUnitaire = lignes.find(l => /\d+[.,]\d{2}\s*\$\s*\//.test(l)) || '';
            const titre = (lien.innerText || '').trim() || lignes.find(l => !l.includes('$') && l.length > 3) || '';
            const marque = carte.querySelector('[data-testid*="brand"], [class*="brand"]')?.innerText?.trim() || '';
            const formatBrut = carte.querySelector('[data-testid*="package"], [class*="package"], [class*="size"]')?.innerText?.trim() || '';
            const format = formatBrut.split(',')[0].trim();
            const img = carte.querySelector('img')?.src || '';

            const titreDejaMarque = marque && titre.toLowerCase().startsWith(marque.toLowerCase());
            const titreDejaFormat = format && titre.toLowerCase().includes(format.toLowerCase());

            const nomComplet = [
              titreDejaMarque ? '' : marque,
              titre,
              titreDejaFormat ? '' : format
            ]
              .filter(Boolean)
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();

            liste.push({
              nomComplet,
              prixActuelTxt: prixLignes[0],
              prixRegTxt: prixLignes.length > 1 ? prixLignes[1] : '',
              prixUnitaire,
              image: img.startsWith('http') ? img : ''
            });
          }
          return liste;
        });

        let ajoutesPage = 0;
        for (const p of produits) {
          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!p.nomComplet || !prix || prix < 0.25 || prix > 5000) continue;

          const cle = p.nomComplet.toLowerCase();
          if (titresDejaVusRayon.has(cle)) continue;
          titresDejaVusRayon.add(cle);

          const prixRegulier = nettoyerPrix(p.prixRegTxt);
          const enSpecial = Boolean(prixRegulier && prixRegulier > prix);

          if (!catalogue[cle]) catalogue[cle] = { offres: {} };
          catalogue[cle].offres['Provigo'] = {
            nom: p.nomComplet,
            prix,
            prixRegulier: prixRegulier || prix,
            enSpecial,
            prixUnitaire: p.prixUnitaire,
            image: p.image,
            rayon: nomRayon,
            maj: new Date().toISOString().split('T')[0]
          };
          compteurProvigo++;
          ajoutesPage++;
        }

        console.log(`   • Provigo / ${nomRayon} (page ${pageNum}) : +${ajoutesPage} nouveaux produits`);
        if (ajoutesPage === 0) break;
        await pauseAleatoire(1800, 2800);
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
  console.log(`\n✅ Provigo terminé : ${compteurProvigo} articles enregistrés. Total catalogue : ${Object.keys(catalogue).length}`);
})();