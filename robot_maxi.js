const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_natif');
const URL_ACCUEIL_MAXI = 'https://www.maxi.ca/fr/alimentation/c/27985';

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
    URL_ACCUEIL_MAXI
  ], { detached: true, stdio: 'ignore' });

  console.log('🚀 Lancement de Google Chrome natif sur Maxi Alimentation...');
  await new Promise(r => setTimeout(r, 5000));

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  const pageAccueil = context.pages()[0] || await context.newPage();

  let liensRayons = [];
  try {
    await pageAccueil.waitForTimeout(3500);
    liensRayons = await pageAccueil.evaluate(() => {
      const ancres = Array.from(document.querySelectorAll('a[href*="/c/"]'));
      const urls = new Set();
      for (const a of ancres) {
        const href = a.href.split('?')[0].replace(/\/$/, '');
        if (href.includes('maxi.ca/fr/') && !href.includes('/c/27985') && !href.includes('/promotions')) {
          urls.add(href);
        }
      }
      return Array.from(urls);
    });
  } catch (err) {
    console.log(`⚠️ Erreur accueil Maxi : ${err.message.split('\n')[0]}`);
  }

  if (liensRayons.length === 0) liensRayons = [URL_ACCUEIL_MAXI];
  console.log(`📂 ${liensRayons.length} sous-rayons détectés chez Maxi.`);
  let compteurMaxi = 0;

  for (const urlRayon of liensRayons) {
    const nomRayon = decodeURIComponent(urlRayon.split('/fr/')[1]?.split('/c/')[0] || 'rayon');
    const pageRayon = await context.newPage();

    try {
      for (let pageNum = 1; pageNum <= 25; pageNum++) {
        const urlPage = pageNum === 1 ? urlRayon : `${urlRayon}?page=${pageNum}`;
        await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await pageRayon.waitForSelector('a[href*="/p/"]', { timeout: 9000 }).catch(() => {});
        await pauseAleatoire(1800, 2800);

        // Lecture directe des cartes produits affichées dans Chrome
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
            const format = carte.querySelector('[data-testid*="package"], [class*="package"], [class*="size"]')?.innerText?.trim() || '';
            const img = carte.querySelector('img')?.src || '';

            const nomComplet = [marque, titre, format]
              .filter((v, i, arr) => v && arr.indexOf(v) === i)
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

        if (produits.length === 0) {
          console.log(`   • Maxi / ${nomRayon} : fin (page ${pageNum} vide)`);
          break;
        }

        let ajoutesPage = 0;
        for (const p of produits) {
          const prix = nettoyerPrix(p.prixActuelTxt);
          if (!p.nomComplet || !prix || prix < 0.25) continue;

          const prixRegulier = nettoyerPrix(p.prixRegTxt);
          const enSpecial = Boolean(prixRegulier && prixRegulier > prix);
          const cle = p.nomComplet.toLowerCase();

          if (!catalogue[cle]) catalogue[cle] = { offres: {} };
          catalogue[cle].offres['Maxi'] = {
            nom: p.nomComplet,
            prix,
            prixRegulier: prixRegulier || prix,
            enSpecial,
            prixUnitaire: p.prixUnitaire,
            image: p.image,
            rayon: nomRayon,
            maj: new Date().toISOString().split('T')[0]
          };
          compteurMaxi++;
          ajoutesPage++;
        }

        console.log(`   • Maxi / ${nomRayon} (page ${pageNum}) : ${ajoutesPage} produits`);
        if (ajoutesPage === 0) break;
        await pauseAleatoire(1800, 3000);
      }
    } catch (err) {
      console.log(`   ⚠️ Rayon ${nomRayon} ignoré (${err.message.split('\n')[0]})`);
    } finally {
      await pageRayon.close();
    }

    fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
  }

  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n✅ Maxi terminé : ${compteurMaxi} articles enregistrés. Total catalogue : ${Object.keys(catalogue).length}`);
})();