const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const FICHIER_CATALOGUE = 'catalogue.json';
const DOSSIER_PROFIL = path.join(__dirname, 'profil_chrome_metro_superc');

const BANNIERES = [
  {
    nom: 'Super C',
    urlAccueil: 'https://www.superc.ca/allees'
  },
  {
    nom: 'Metro',
    urlAccueil: 'https://www.metro.ca/epicerie-en-ligne/allees'
  }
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

async function attendreSiCloudflare(page) {
  const estBloque = async () => {
    const titre = (await page.title().catch(() => '')).toLowerCase();
    if (titre.includes('just a moment') || titre.includes('instant') || titre.includes('vérification') || titre.includes('attention required')) {
      return true;
    }
    return await page.locator('text=/vérifiez que vous êtes humain|verify you are human/i').first().isVisible().catch(() => false);
  };

  if (!(await estBloque())) return;

  console.log('\n🛡️ Vérification Cloudflare détectée ! Coche la case dans Chrome si nécessaire (attente max 2 min)...');
  const debut = Date.now();
  while (await estBloque()) {
    if (Date.now() - debut > 120000) {
      console.log('⚠️ Toujours bloqué après 2 min, on continue...');
      break;
    }
    await pauseAleatoire(2500, 3500);
  }
  await pauseAleatoire(2000, 3000);
  console.log('✅ Débloqué ! Reprise de la récolte...\n');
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
    BANNIERES[0].urlAccueil
  ], { detached: true, stdio: 'ignore' });

  console.log('🚀 Lancement de Google Chrome natif pour Super C & Metro...');
  await pauseAleatoire(5000, 6500);

  let browser;
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  } catch {
    console.log('🚀 Lancement automatique de Chrome en mode débogage...');
    const chromeProc = spawn(chromePath, [
      '--remote-debugging-port=9222',
      `--user-data-dir=${DOSSIER_PROFIL}`,
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check'
    ], { detached: true, stdio: 'ignore' });
    chromeProc.unref();

    for (let i = 0; i < 15; i++) {
      await pauseAleatoire(1000, 1500);
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
        break;
      } catch {}
    }
    if (!browser) throw new Error('Impossible de démarrer Chrome automatiquement sur le port 9222');
  }
  const context = browser.contexts()[0];

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  const page = context.pages()[0] || await context.newPage();

  for (const banniere of BANNIERES) {
    console.log(`\n🚀 Ouverture de ${banniere.nom}...`);
    let compteurBanniere = 0;
    let liensAllees = [];

    try {
      await page.goto(banniere.urlAccueil, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await pauseAleatoire(3000, 4500);
      await attendreSiCloudflare(page);

      liensAllees = await page.evaluate(() => {
        const ancres = Array.from(document.querySelectorAll('a[href*="/allees/"]'));
        const urls = new Set();
        for (const a of ancres) {
          const href = a.href.split('?')[0].replace(/\/$/, '');
          if (href.includes('-page-')) continue;
          const apresAllees = href.split('/allees/')[1] || '';
          const sousSegments = apresAllees.split('/').filter(Boolean);
          if (sousSegments.length === 1 || sousSegments.length === 2) {
            urls.add(href);
          }
        }
        return Array.from(urls);
      });
    } catch (err) {
      console.log(`⚠️ Impossible de lister les rayons de ${banniere.nom} : ${err.message}`);
    }

    // Découverte automatique des sous-allées (niveau 2) à l'intérieur de chaque rayon principal
    const sousAlleesSet = new Set();
    for (const urlParent of liensAllees) {
      try {
        await page.goto(urlParent, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await pauseAleatoire(1800, 2800);
        await attendreSiCloudflare(page);
        const enfants = await page.evaluate((parentUrl) => {
          const prefixe = parentUrl.replace(/\/$/, '') + '/';
          return Array.from(document.querySelectorAll('a[href*="/allees/"]'))
            .map(a => a.href.split('?')[0].replace(/\/$/, ''))
            .filter(h => h.startsWith(prefixe) && !h.includes('-page-') && h.slice(prefixe.length).split('/').filter(Boolean).length === 1);
        }, urlParent);
        if (enfants.length > 0) {
          enfants.forEach(e => sousAlleesSet.add(e));
        } else {
          sousAlleesSet.add(urlParent);
        }
      } catch {
        sousAlleesSet.add(urlParent);
      }
    }
    if (sousAlleesSet.size > 0) {
      liensAllees = Array.from(sousAlleesSet);
    }
    console.log(`📂 ${liensAllees.length} sous-rayons complets détectés chez ${banniere.nom}.`);

    for (const urlAllee of liensAllees) {
      const nomRayon = decodeURIComponent(urlAllee.split('/').pop() || 'rayon');
      let pageNum = 1;

      try {
        await page.goto(urlAllee, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await pauseAleatoire(3000, 4500);
        await attendreSiCloudflare(page);

        while (true) {
          await page.waitForSelector('.default-product-tile, .product-tile', { timeout: 8000 }).catch(() => {});
          await attendreSiCloudflare(page);

          const produits = await page.evaluate(() => {
            const cartes = document.querySelectorAll('.default-product-tile, .product-tile');
            return Array.from(cartes).map(carte => {
              const marque = carte.querySelector('.head__brand, .product-brand')?.innerText?.trim() || '';
              const titre = carte.querySelector('.head__title, .product-name')?.innerText?.trim() || '';
              const format = carte.querySelector('.head__unit-details, .product-unit')?.innerText?.trim() || '';
              const prixActuelTxt = carte.querySelector('.pricing__sale-price, .price-update')?.innerText?.trim() || '';
              const prixRegTxt = carte.querySelector('.pricing__before-price, .before-price')?.innerText?.trim() || '';
              const prixUnitaire = carte.querySelector('.pricing__secondary-price, .unit-price')?.innerText?.trim() || '';

              // 1. Extraction du code produit (SKU / CUP Metro-Super C)
              let sku = carte.getAttribute('data-product-code') || '';
              if (!sku) {
                const lienProduit = carte.querySelector('a[href*="/p/"]');
                const matchSku = (lienProduit?.getAttribute('href') || '').match(/\/p\/([a-z0-9_-]+)/i);
                if (matchSku) sku = matchSku[1];
              }

              // 2. Vraie photo du produit (en ignorant heart.svg et autres icônes)
              let image = '';
              const imgs = Array.from(carte.querySelectorAll('picture img, .defaultable-picture img, img'));
              for (const imgEl of imgs) {
                const candidats = [
                  imgEl.getAttribute('data-src'),
                  imgEl.getAttribute('src'),
                  (imgEl.getAttribute('srcset') || '').split(',')[0]?.trim().split(' ')[0]
                ].filter(Boolean);

                for (const url of candidats) {
                  if (
                    url.startsWith('http') &&
                    !/heart|icon|actions|badge|\.svg(\?|$)/i.test(url)
                  ) {
                    image = url;
                    break;
                  }
                }
                if (image) break;
              }

              // 3. Nom complet propre sans doublon marque/format
              const titreLower = titre.toLowerCase();
              const parties = [];
              if (marque && !titreLower.includes(marque.toLowerCase())) parties.push(marque);
              if (titre) parties.push(titre);
              if (format && !titreLower.includes(format.toLowerCase())) parties.push(format);

              return {
                sku,
                marque: marque.trim(),
                titreSeul: titre.trim(),
                format: format.trim(),
                nomComplet: parties.join(' ').replace(/\s+/g, ' ').trim(),
                prixActuelTxt,
                prixRegTxt,
                prixUnitaire,
                image
              };
            });
          });

          if (produits.length === 0) break;

          for (const p of produits) {
            const prix = nettoyerPrix(p.prixActuelTxt);
            if (!p.nomComplet || !prix || prix < 0.25) continue;

            const prixRegulier = nettoyerPrix(p.prixRegTxt);
            const enSpecial = Boolean(prixRegulier && prixRegulier > prix);
            const cle = p.nomComplet.toLowerCase();

            if (!catalogue[cle]) catalogue[cle] = { offres: {} };
            catalogue[cle].offres[banniere.nom] = {
              nom: p.nomComplet,
              marque: p.marque,
              titreSeul: p.titreSeul,
              format: p.format,
              sku: p.sku || '',
              prix,
              prixRegulier: prixRegulier || prix,
              enSpecial,
              prixUnitaire: p.prixUnitaire,
              image: p.image,
              rayon: nomRayon,
              maj: new Date().toISOString().split('T')[0]
            };
            compteurBanniere++;
          }

          console.log(`   • ${banniere.nom} / ${nomRayon} (page ${pageNum}) : ${produits.length} produits`);

          const urlSuivante = await page.evaluate((numActuel) => {
            const lienNext = document.querySelector('a.ppn--element[aria-label*="Suivant"], a.ppn--element[aria-label*="Next"], a[rel="next"]');
            if (lienNext && lienNext.href) return lienNext.href;
            const lienPage = Array.from(document.querySelectorAll('a.ppn--element')).find(a => a.innerText.trim() === String(numActuel + 1));
            return lienPage ? lienPage.href : null;
          }, pageNum);

          if (!urlSuivante || pageNum >= 80) break;

          pageNum++;
          await pauseAleatoire(3000, 5000);
          await page.goto(urlSuivante, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await pauseAleatoire(2500, 4000);
        }
      } catch (err) {
        console.log(`   ⚠️ Rayon ${nomRayon} ignoré (${err.message.split('\n')[0]})`);
      }

      fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
      await pauseAleatoire(2000, 3500);
    }

    console.log(`✅ ${banniere.nom} terminé : ${compteurBanniere} articles enregistrés.`);
  }

  await browser.close();
  try { process.kill(processusChrome.pid); } catch {}
  console.log(`\n🎉 Mise à jour terminée ! Total dans catalogue.json : ${Object.keys(catalogue).length} produits.`);
})();