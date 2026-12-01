const { chromium } = require('playwright');
const fs = require('fs');

const FICHIER_CATALOGUE = 'catalogue.json';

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

(async () => {
  const catalogue = chargerCatalogue();
  const browser = await chromium.launch({
    headless: false,
    args: ['--disable-blink-features=AutomationControlled']
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    locale: 'fr-CA',
    viewport: { width: 1280, height: 800 }
  });

  for (const banniere of BANNIERES) {
    console.log(`\n🚀 Ouverture de ${banniere.nom}...`);
    let compteurBanniere = 0;
    let liensAllees = [];

    // 1. Onglet dédié uniquement pour lister les rayons de la bannière
    const pageAccueil = await context.newPage();
    try {
      await pageAccueil.goto(banniere.urlAccueil, { waitUntil: 'load', timeout: 35000 });
      await pageAccueil.waitForTimeout(3000);

      liensAllees = await pageAccueil.evaluate(() => {
        const ancres = Array.from(document.querySelectorAll('a[href*="/allees/"]'));
        const urls = new Set();
        for (const a of ancres) {
          const href = a.href.split('?')[0].replace(/\/$/, '');
          if (href.includes('-page-')) continue;
          const apresAllees = href.split('/allees/')[1] || '';
          const sousSegments = apresAllees.split('/').filter(Boolean);
          if (sousSegments.length === 1) {
            urls.add(href);
          }
        }
        return Array.from(urls);
      });
    } catch (err) {
      console.log(`⚠️ Impossible de lister les rayons de ${banniere.nom} : ${err.message}`);
    } finally {
      await pageAccueil.close();
    }

    console.log(`📂 ${liensAllees.length} rayons détectés chez ${banniere.nom}.`);

    // 2. Un onglet isolé par rayon (aucune collision possible entre rayons)
    for (const urlAllee of liensAllees) {
      const nomRayon = urlAllee.split('/').pop();
      const pageRayon = await context.newPage();
      let pageNum = 1;

      try {
        await pageRayon.goto(urlAllee, { waitUntil: 'load', timeout: 30000 });
        await pageRayon.waitForTimeout(2500);

        while (true) {
          await pageRayon.waitForSelector('.default-product-tile, .product-tile', { timeout: 6000 }).catch(() => {});

          const produits = await pageRayon.evaluate(() => {
            const cartes = document.querySelectorAll('.default-product-tile, .product-tile');
            return Array.from(cartes).map(carte => {
              const marque = carte.querySelector('.head__brand, .product-brand')?.innerText?.trim() || '';
              const titre = carte.querySelector('.head__title, .product-name')?.innerText?.trim() || '';
              const format = carte.querySelector('.head__unit-details, .product-unit')?.innerText?.trim() || '';
              const prixActuelTxt = carte.querySelector('.pricing__sale-price, .price-update')?.innerText?.trim() || '';
              const prixRegTxt = carte.querySelector('.pricing__before-price, .before-price')?.innerText?.trim() || '';
              const prixUnitaire = carte.querySelector('.pricing__secondary-price, .unit-price')?.innerText?.trim() || '';
              const img = carte.querySelector('img')?.src || '';

              return {
                nomComplet: [marque, titre, format].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
                prixActuelTxt,
                prixRegTxt,
                prixUnitaire,
                image: img.startsWith('http') ? img : ''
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
              prix,
              prixRegulier: prixRegulier || prix,
              enSpecial,
              prixUnitaire: p.prixUnitaire,
              image: p.image,
              maj: new Date().toISOString().split('T')[0]
            };
            compteurBanniere++;
          }

          console.log(`   • ${banniere.nom} / ${nomRayon} (page ${pageNum}) : ${produits.length} produits`);

          const urlSuivante = await pageRayon.evaluate((numActuel) => {
            const lienNext = document.querySelector('a.ppn--element[aria-label*="Suivant"], a.ppn--element[aria-label*="Next"], a[rel="next"]');
            if (lienNext && lienNext.href) return lienNext.href;
            const lienPage = Array.from(document.querySelectorAll('a.ppn--element')).find(a => a.innerText.trim() === String(numActuel + 1));
            return lienPage ? lienPage.href : null;
          }, pageNum);

          if (!urlSuivante || pageNum >= 45) break;

          pageNum++;
          await pageRayon.waitForTimeout(2000);
          await pageRayon.goto(urlSuivante, { waitUntil: 'load', timeout: 30000 });
          await pageRayon.waitForTimeout(2000);
        }
      } catch (err) {
        console.log(`   ⚠️ Rayon ${nomRayon} ignoré (${err.message.split('\n')[0]})`);
      } finally {
        await pageRayon.close();
      }

      fs.writeFileSync(FICHIER_CATALOGUE, JSON.stringify(catalogue));
      await new Promise(r => setTimeout(r, 1500));
    }

    console.log(`✅ ${banniere.nom} terminé : ${compteurBanniere} articles enregistrés.`);
  }

  await browser.close();
  console.log(`\n🎉 Mise à jour terminée ! Total dans catalogue.json : ${Object.keys(catalogue).length} produits.`);
})();