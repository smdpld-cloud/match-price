const fs = require('fs');
const path = require('path');

const API_KEY = process.env.VYNN_API_KEY;
if (!API_KEY) {
  console.error('❌ Clé VynnAI manquante ! Lance d\'abord : $env:VYNN_API_KEY="TA_CLE"');
  process.exit(1);
}

const CHEMIN_BASE = path.join(__dirname, 'base_maitre.json');
const CHEMIN_CATALOGUE = path.join(__dirname, 'catalogue.json');
const CHEMIN_PROG = path.join(__dirname, 'vynn_progression.json');

// Limite sécuritaire par défaut pour préserver ton forfait gratuit (500 appels/mois)
// Utilisation : node importer_vynn.js --max 25
const idxMax = process.argv.indexOf('--max');
const MAX_APPELS = idxMax >= 0 ? Math.max(1, parseInt(process.argv[idxMax + 1], 10) || 25) : 25;

// Bannières ciblées (priorité : Maxi, Provigo, Walmart)
const MAP_BANNIERES = {
  maxi: 'Maxi',
  provigo: 'Provigo',
  walmart: 'Walmart',
  iga: 'IGA',
  metro: 'Metro',
  superc: 'Super C',
  'super c': 'Super C',
  super_c: 'Super C'
};

function normaliserUpc12(upcBrut) {
  const digits = String(upcBrut || '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return '';
  return digits.padStart(12, '0');
}

function attendre(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function chargerJson(chemin, defaut) {
  try {
    return JSON.parse(fs.readFileSync(chemin, 'utf8'));
  } catch {
    return defaut;
  }
}

(async () => {
  const baseMaitre = chargerJson(CHEMIN_BASE, {});
  const catalogue = chargerJson(CHEMIN_CATALOGUE, {});
  const prog = chargerJson(CHEMIN_PROG, { upcsVerifies: {} });
  if (!prog.upcsVerifies) prog.upcsVerifies = {};

  function sansAccents(txt) {
    return String(txt || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  const MARQUES_MAISON_EXCLUES = /\b(selection|irresistibles?|compliments|panache|sans\s+nom|le\s+choix\s+du\s+president|menu\s+bleu|great\s+value|mon\s+marche\s+fraicheur)\b/i;
  const GRANDES_MARQUES_PRIORITAIRES = /\b(natrel|lactantia|beatrice|quebon|fairlife|oreo|christie|dare|ritz|ruffles|lays|doritos|liberte|olympic|yoplait|danone|activia|astro|oikos|silk|kraft|philadelphia|black\s+diamond|heinz|hellmanns|frenchs|barilla|catelli|classico|olymel|lafleur|dubreton|maple\s+leaf|maple\s+lodge|villaggio|bon\s+matin|gadoua|pom|oasis|tropicana|pepsi|coca[- ]?cola|nescafe|folgers|tim\s+hortons|cashmere|royale|charmin|bounty|scotties|tide|dawn|st[- ]?hubert)\b/i;

  function medianePrixExistants(mags) {
    const prix = Object.entries(mags || {})
      .filter(([m, info]) => ['IGA', 'Metro', 'Super C'].includes(m) && Number(info?.prix) > 0)
      .map(([, info]) => Number(info.prix))
      .sort((a, b) => a - b);
    if (prix.length === 0) return null;
    return prix[Math.floor(prix.length / 2)];
  }

  // Prioriser les marques nationales qui ont un UPC et à qui il manque Maxi ou Provigo
  const cibles = [];
  let ignoresMarqueMaison = 0;
  for (const [id, prod] of Object.entries(baseMaitre)) {
    const upc = normaliserUpc12(prod.upc);
    if (!upc) continue;
    if (prog.upcsVerifies[upc]) continue;

    const nomNorm = sansAccents(prod.nom_maitre || '');
    const marqueNorm = sansAccents(prod.marque || '');

    // Éviter de gaspiller des appels gratuits sur les marques maison exclusives (Metro/Super C/IGA)
    if (MARQUES_MAISON_EXCLUES.test(nomNorm) || MARQUES_MAISON_EXCLUES.test(marqueNorm)) {
      ignoresMarqueMaison++;
      continue;
    }

    const mags = prod.magasins || {};
    const manqueMaxi = !mags.Maxi;
    const manqueProvigo = !mags.Provigo;
    if (!manqueMaxi && !manqueProvigo) continue;

    const matchMarque = nomNorm.match(GRANDES_MARQUES_PRIORITAIRES) || marqueNorm.match(GRANDES_MARQUES_PRIORITAIRES);
    const estStar = matchMarque ? 10 : 0;
    const cleMarque = matchMarque ? matchMarque[1] : (marqueNorm || nomNorm.split(/\s+/)[0] || 'autre');

    cibles.push({
      id,
      upc,
      nomMaitre: prod.nom_maitre,
      cleMarque,
      estStar: Boolean(matchMarque),
      prixRef: medianePrixExistants(mags),
      priorite: estStar + (manqueMaxi ? 2 : 0) + (manqueProvigo ? 1 : 0)
    });
  }
  console.log(`⏭️  ${ignoresMarqueMaison} produits de marques maison exclusives ignorés (appels économisés).`);

  // Répartition équilibrée (round-robin) : 1 produit par grande marque à tour de rôle
  // au lieu de passer 40 appels sur le même lait/beurre avant de toucher POM, Nescafé, Oreo ou Cashmere !
  const groupesParMarque = new Map();
  for (const c of cibles) {
    const cle = `${c.estStar ? '1' : '0'}_${c.cleMarque}`;
    if (!groupesParMarque.has(cle)) groupesParMarque.set(cle, []);
    groupesParMarque.get(cle).push(c);
  }
  for (const arr of groupesParMarque.values()) {
    arr.sort((a, b) => b.priorite - a.priorite);
  }
  function roundRobin(cles) {
    const out = [];
    let reste = true;
    let tour = 0;
    while (reste) {
      reste = false;
      for (const cle of cles) {
        const arr = groupesParMarque.get(cle);
        if (tour < arr.length) {
          out.push(arr[tour]);
          reste = true;
        }
      }
      tour++;
    }
    return out;
  }
  const clesStars = [...groupesParMarque.keys()].filter(k => k.startsWith('1_')).sort();
  const clesAutres = [...groupesParMarque.keys()].filter(k => k.startsWith('0_')).sort();
  const ciblesEquilibrees = [...roundRobin(clesStars), ...roundRobin(clesAutres)];
  const aTraiter = ciblesEquilibrees.slice(0, MAX_APPELS);

  console.log(`🔎 ${cibles.length} produits UPC éligibles (sans Maxi ou Provigo).`);
  console.log(`🚀 Traitement de ${aTraiter.length} produit(s) (--max ${MAX_APPELS})...`);

  let appels = 0;
  let ajoutsMaxi = 0;
  let ajoutsProvigo = 0;
  let ajoutsWalmart = 0;

  for (const cible of aTraiter) {
    const url = `https://vynn.ai/v1/products/lookup?upc=${encodeURIComponent(cible.upc)}&province=QC`;
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${API_KEY}` }
      });

      if (res.status === 429) {
        console.log('⏳ Limite d\'appels atteinte (HTTP 429). Progression sauvegardée, arrêt propre.');
        break;
      }

      if (!res.ok) {
        console.log(`   ⚠️ UPC ${cible.upc} : HTTP ${res.status}`);
        prog.upcsVerifies[cible.upc] = { date: new Date().toISOString().split('T')[0], ok: false };
        continue;
      }

      const data = await res.json();
      appels++;
      const offres = Array.isArray(data.offers) ? data.offers : [];

      const prodMaitre = baseMaitre[cible.id];
      if (!prodMaitre.magasins) prodMaitre.magasins = {};

      const ajoutesIci = [];
      for (const o of offres) {
        const mag = MAP_BANNIERES[String(o.banner || '').toLowerCase()];
        if (!mag) continue;
        // On n'écrase pas les données déjà plus complètes de IGA / Metro / Super C
        if (['IGA', 'Metro', 'Super C'].includes(mag) && prodMaitre.magasins[mag]) continue;

        const prix = Number(o.current_price);
        if (!prix || isNaN(prix) || prix <= 0) continue;

        // Protection contre les prix multi-achats / aberrants (ex: 12.00$ pour 90g quand Metro est à 4.99$)
        if (cible.prixRef && prix > cible.prixRef * 2.2 && (prix - cible.prixRef) > 3) {
          console.log(`   ⏭️  Prix aberrant ignoré (${mag}: ${prix.toFixed(2)}$ vs réf ${cible.prixRef.toFixed(2)}$) sur ${cible.nomMaitre}`);
          continue;
        }

        const puVal = o.comparison_unit_price ?? o.unit_price;
        const puUnite = o.comparison_unit_price_per ?? o.unit_price_per ?? '';
        const prixUnitaire = puVal ? `${Number(puVal).toFixed(2).replace('.', ',')} $ / ${puUnite}` : '';

        // Garde le meilleur prix (ou le plus frais) si plusieurs succursales de la même bannière répondent
        const existant = prodMaitre.magasins[mag];
        const estPlusFrais = o.freshness_status === 'current';
        if (existant && existant.source === 'vynn' && !estPlusFrais && prix >= existant.prix) {
          continue;
        }

        const cleCat = String(cible.nomMaitre).toLowerCase();
        prodMaitre.magasins[mag] = {
          nom: cible.nomMaitre, // Garde le nom français du Québec !
          prix: parseFloat(prix.toFixed(2)),
          enSpecial: Boolean(o.on_sale),
          image: o.image_url || prodMaitre.magasins.Metro?.image || '',
          prixUnitaire,
          cle_catalogue: cleCat,
          upc: cible.upc,
          source: 'vynn'
        };

        // Ajouter aussi dans catalogue.json pour la cohérence avec serveur.js
        if (!catalogue[cleCat]) catalogue[cleCat] = { offres: {} };
        catalogue[cleCat].offres[mag] = {
          nom: cible.nomMaitre,
          marque: o.brand || prodMaitre.marque || '',
          format: o.size_raw || prodMaitre.format || '',
          sku: cible.upc,
          prix: parseFloat(prix.toFixed(2)),
          enSpecial: Boolean(o.on_sale),
          prixUnitaire,
          image: o.image_url || '',
          rayon: prodMaitre.categorie || '',
          maj: new Date().toISOString().split('T')[0],
          source: 'vynn'
        };

        if (mag === 'Maxi') ajoutsMaxi++;
        if (mag === 'Provigo') ajoutsProvigo++;
        if (mag === 'Walmart') ajoutsWalmart++;
        ajoutesIci.push(`${mag}: ${prix.toFixed(2)}$`);
      }

      prog.upcsVerifies[cible.upc] = {
        date: new Date().toISOString().split('T')[0],
        offres: offres.length
      };

      if (ajoutesIci.length > 0) {
        console.log(`   ✅ ${cible.nomMaitre} -> ${ajoutesIci.join(' | ')}`);
      } else {
        console.log(`   • ${cible.nomMaitre} (${cible.upc}) : aucune offre QC trouvée`);
      }

      await attendre(200);
    } catch (err) {
      console.log(`   ⚠️ Erreur UPC ${cible.upc} : ${err.message}`);
    }
  }

  fs.writeFileSync(CHEMIN_BASE, JSON.stringify(baseMaitre, null, 2), 'utf8');
  fs.writeFileSync(CHEMIN_CATALOGUE, JSON.stringify(catalogue), 'utf8');
  fs.writeFileSync(CHEMIN_PROG, JSON.stringify(prog, null, 2), 'utf8');

  console.log(`\n🎉 Terminé ! Appels VynnAI utilisés : ${appels}`);
  console.log(`   • Maxi ajoutés/maj    : ${ajoutsMaxi}`);
  console.log(`   • Provigo ajoutés/maj : ${ajoutsProvigo}`);
  console.log(`   • Walmart ajoutés/maj : ${ajoutsWalmart}`);
})();