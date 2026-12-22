const fs = require('fs');
const path = require('path');

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const MODE_NETTOYAGE_SEUL = process.argv.includes('--nettoyer-seul');
const MODE_LOCAL = process.argv.includes('--local');
const MODE_PAR_MARQUE = process.argv.includes('--par-marque');
const MODE_VIANDES = process.argv.includes('--viandes');

if (!API_KEY && !MODE_NETTOYAGE_SEUL && !MODE_LOCAL && !MODE_VIANDES) {
  console.error('❌ Clé API manquante ! Lance d\'abord : $env:GEMINI_API_KEY="TA_CLE_ICI" (ou utilise --local / --nettoyer-seul)');
  process.exit(1);
}

const BANNIERES_BETA = ['IGA', 'Metro', 'Maxi', 'Super C', 'Provigo'];

const CATEGORIES = [
  // Produits laitiers & oeufs
  'lait', 'beurre', 'oeufs', 'fromage', 'yogourt', 'creme', 'margarine',
  // Viandes & poissons
  'poulet', 'bacon', 'boeuf', 'porc', 'jambon', 'saucisse', 'saumon', 'thon', 'crevette',
  // Boulangerie
  'pain', 'bagel', 'tortilla', 'muffin',
  // Garde-manger
  'cereales', 'pates', 'spaghetti', 'riz', 'sauce', 'soupe', 'huile', 'ketchup', 'mayonnaise',
  'beurre arachide', 'confiture', 'farine', 'sucre', 'sirop',
  // Boissons & collations
  'cafe', 'jus', 'boisson', 'eau', 'biscuit', 'croustilles', 'chocolat', 'craquelins',
  // Surgelés
  'pizza', 'frites', 'creme glacee',
  // Ménage & hygiène
  'papier hygienique', 'essuie tout', 'detergent', 'savon', 'dentifrice', 'shampooing'
];

const CHEMIN_CATALOGUE = path.join(__dirname, 'catalogue.json');
const CHEMIN_BASE = path.join(__dirname, 'base_maitre.json');
const CHEMIN_CATALOGUE_PROPRE = path.join(__dirname, 'catalogue_normalise.json');

const STOP_WORDS_LOCAL = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'au', 'aux', 'et', 'en', 'd', 'l', 'a', 'un', 'une', 'pour', 'par', 'avec', 'sans'
]);

const MARQUES_MAISON = new Set([
  'selection', 'irresistibles', 'irresistible', 'compliments', 'panache', 'sans nom',
  'le choix du president', 'pc', 'menu bleu', 'great value', 'mon marche fraicheur'
]);

const VARIANTES_CRITIQUES = [
  'poitrine', 'cuisse', 'pilon', 'aile', 'coeur', 'foie', 'gesier', 'filet', 'hache',
  'fume', 'erable', 'poivre', 'epais', 'sans sucre', 'reduit en sel', 'sans sel', 'sans lactose'
];

// ==========================================
// 1. NETTOYAGE BANNIÈRE PAR BANNIÈRE
// ==========================================
function normaliserSynonymes(s) {
  return String(s || '')
    .replace(/œ/gi, 'oe')
    .replace(/shampooing/gi, 'shampoing')
    .replace(/essuie[- ]?tout/gi, 'essuie tout')
    .replace(/\b2\s*plis\b/gi, '2 epaisseurs')
    .replace(/\bdeux\s*epaisseurs\b/gi, '2 epaisseurs')
    .replace(/rouleaux\s*x\s*/gi, 'x');
}

function normaliserMagasin(nomBrut) {
  const n = normaliserSynonymes(nomBrut).toLowerCase();
  if (n.includes('iga')) return 'IGA';
  if (n.includes('metro')) return 'Metro';
  if (n.includes('maxi')) return 'Maxi';
  if (n.includes('super c')) return 'Super C';
  if (n.includes('provigo')) return 'Provigo';
  return nomBrut || '';
}

function extrairePrixUnitaireReel(prixBrut, prixUnitaireBrut) {
  const prix = Number(prixBrut);
  if (!prix || isNaN(prix) || prix <= 0) return { prix: NaN, estMultiAchat: false };

  const pu = String(prixUnitaireBrut || '').replace(/\u00a0/g, ' ');
  const mChacun = pu.match(/\bou\s+(\d+(?:[.,]\d{1,2}))\s*\$?\s*(?:ch\.?|chaque|ea|un\.?)\b/i);
  if (mChacun) {
    const prixCh = parseFloat(mChacun[1].replace(',', '.'));
    if (!isNaN(prixCh) && prixCh > 0 && prixCh < prix) {
      return { prix: prixCh, estMultiAchat: true };
    }
  }
  return { prix, estMultiAchat: false };
}

function decollerTitresBanniere(titre) {
  let t = String(titre || '');
  t = t
    .replace(/^sale\s*:\s*,?\s*formerly\s*:\s*/i, '')
    .replace(/^nouveau(?=[A-ZÀ-Ÿa-zà-ÿ])/gi, '')
    .replace(/pr[ée]par[ée]\s+au\s+qu[ée]bec/gi, ' ')
    .replace(/pr[ée]par[ée]\s+au\s+canada/gi, ' ')
    .replace(/([a-zà-ÿ])(\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|un|ea|ch)\b)/gi, '$1 $2')
    .replace(/(\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|un|ea|ch))([a-zà-ÿ])/gi, '$1 $2')
    .replace(/(\d+%)(?=[a-zà-ÿ])/gi, '$1 ');

  const marquesCollees = ['natrel', 'lactantia', 'beatrice', 'quebon', 'olymel', 'lafleur', 'dubreton', 'burnbrae', 'compliments', 'selection', 'irresistibles', 'kraft', 'heinz', 'catelli', 'barilla'];
  for (const m of marquesCollees) {
    t = t.replace(new RegExp(`([a-zà-ÿ])(${m})`, 'gi'), '$1 $2');
    t = t.replace(new RegExp(`(${m})([a-zà-ÿ]{3,})`, 'gi'), '$1 $2');
  }
  return t;
}

function normaliserUnitesTexte(str) {
  return String(str || '')
    .replace(/\b(?:lot|paq|paquet)\s+de\s+(\d+)\b/gi, '$1 un')
    .replace(/\b(\d+)\s*(?:ea|ch|un|unité|unités)\b/gi, '$1 un')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:litres?|l)\b/gi, '$1 L')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:millilitres?|ml)\b/gi, '$1 ml')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:kilogrammes?|kg)\b/gi, '$1 kg')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:grammes?|g)\b/gi, '$1 g')
    .replace(/\s+/g, ' ')
    .trim();
}

function nettoyerMetroSuperC(info) {
  let nom = String(info.nom || '').trim();
  const marque = String(info.marque || '').trim();
  const format = String(info.format || '').trim();

  nom = nom
    .replace(/\b(?:Vendue? individuellement|calibre gros|pondus en liberté)\b/gi, ' ')
    .replace(/,?\s*\d+[.,]\d{2}\s*\$\s*\/\s*(?:100\s*g|kg|lb|un\.?|l|ml)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (format && !normaliserSynonymes(nom).toLowerCase().includes(normaliserSynonymes(format).toLowerCase())) {
    nom = `${nom} ${format}`.trim();
  }

  return {
    nomPropre: normaliserUnitesTexte(nom),
    marque,
    format: normaliserUnitesTexte(format)
  };
}

function nettoyerSelonBanniere(magasin, info) {
  if (magasin === 'Metro' || magasin === 'Super C') {
    return nettoyerMetroSuperC(info);
  }

  let nom = decollerTitresBanniere(info.nom || '')
    .replace(/\b(?:Vendue? individuellement|calibre gros|pondus en liberté)\b/gi, ' ')
    .replace(/,?\s*\d+(?:[.,]\d+)?\s*(?:l|ml|g|kg|ea|un|ch)\s*,\s*\d+[.,]\d{2}\s*\$\s*\/\s*[a-z0-9]+/gi, ' ')
    .replace(/,?\s*\d+[.,]\d{2}\s*\$\s*(?:\/|par|per)\s*[a-z0-9]+/gi, ' ')
    .replace(/\b\d+\s+[.,]?\d{2}\s*(?:\/?\s*100\s*(?:ml|g)|10)\s*$/gi, ' ')
    .replace(/,?\s*cons\.?\s*\d+[.,]\d{2}\s*\$.*$/i, '')
    .replace(/\b([A-Za-zÀ-ÿ0-9']{3,})\s+\1\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
    .trim();

  return {
    nomPropre: normaliserUnitesTexte(nom),
    marque: String(info.marque || '').trim(),
    format: normaliserUnitesTexte(info.format || '')
  };
}

function normaliser(str) {
  return normaliserSynonymes(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normaliserUPC(sku) {
  const brut = String(sku || '').replace(/\D/g, '');
  if (brut.length < 8 || brut.length > 14) return '';
  return brut.replace(/^0+/, '');
}

function slugify(str) {
  return normaliser(str).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 75);
}

function attendre(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function chargerCatalogue() {
  if (!fs.existsSync(CHEMIN_CATALOGUE)) {
    console.error('❌ catalogue.json introuvable.');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(CHEMIN_CATALOGUE, 'utf8'));
}

function chargerBaseMaitre() {
  if (!fs.existsSync(CHEMIN_BASE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CHEMIN_BASE, 'utf8'));
  } catch {
    return {};
  }
}

function construireCatalogueNormalise(catalogue) {
  const propre = { Metro: [], 'Super C': [], IGA: [], Maxi: [], Provigo: [] };

  for (const [cle, prod] of Object.entries(catalogue)) {
    const offres = prod.offres || {};
    for (const [magBrut, info] of Object.entries(offres)) {
      const mag = normaliserMagasin(magBrut);
      if (!BANNIERES_BETA.includes(mag)) continue;

      const { prix } = extrairePrixUnitaireReel(info.prix, info.prixUnitaire);
      if (!prix || isNaN(prix) || prix <= 0) continue;

      const net = nettoyerSelonBanniere(mag, info);
      const norm = normaliser(net.nomPropre);

      if (/\b(?:pour\s+chiens?|pour\s+chats?|friskies|whiskas|litiere|croquettes?)\b/.test(norm)) continue;
      if (prix <= 0.30 && /\b(?:jus|boisson|eau|petillant|soda|liqueur)\b/.test(norm)) continue;

      propre[mag].push({
        cle_catalogue: cle,
        magasin: mag,
        nom: net.nomPropre,
        nomNorm: norm,
        marque: net.marque,
        format: net.format,
        sku: info.sku || '',
        upc: normaliserUPC(info.sku || info.upc || ''),
        prix: parseFloat(prix.toFixed(2)),
        enSpecial: Boolean(info.enSpecial),
        image: info.image || '',
        prixUnitaire: info.prixUnitaire || '',
        rayon: info.rayon || ''
      });
    }
  }

  return propre;
}

// Empêche les écarts de prix aberrants (ex: lot de 14$ vs 3.95$) de polluer base_maitre.json
function filtrerPrixAberrants(magasins) {
  const valeurs = Object.values(magasins).map(m => m.prix).sort((a, b) => a - b);
  if (valeurs.length < 2) return magasins;
  const mediane = valeurs[Math.floor(valeurs.length / 2)];
  const propre = {};
  for (const [mag, info] of Object.entries(magasins)) {
    if (info.prix > mediane * 2.5 && (info.prix - mediane) > 4) continue;
    propre[mag] = info;
  }
  return propre;
}

// ==========================================
// 2. REGROUPEMENT EXACT PAR CODE-BARRES (UPC / GTIN)
// ==========================================
function regrouperParUPC(cataloguePropre, baseMaitre) {
  const parUpc = new Map();

  for (const mag of BANNIERES_BETA) {
    for (const item of (cataloguePropre[mag] || [])) {
      if (!item.upc) continue;
      if (!parUpc.has(item.upc)) parUpc.set(item.upc, []);
      parUpc.get(item.upc).push(item);
    }
  }

  let ajoutes = 0;
  for (const [upc, items] of parUpc.entries()) {
    let magasins = {};
    for (const item of items) {
      if (!magasins[item.magasin] || item.prix < magasins[item.magasin].prix) {
        magasins[item.magasin] = {
          nom: item.nom,
          prix: item.prix,
          enSpecial: item.enSpecial,
          image: item.image,
          prixUnitaire: item.prixUnitaire,
          cle_catalogue: item.cle_catalogue,
          upc
        };
      }
    }

    magasins = filtrerPrixAberrants(magasins);
    if (Object.keys(magasins).length < 2) continue;

    const refItem = items.find(i => i.magasin === 'Metro') || items[0];
    const cleMaitre = slugify(refItem.nom);
    if (!cleMaitre) continue;

    baseMaitre[cleMaitre] = {
      nom_maitre: refItem.nom,
      marque: refItem.marque || '',
      format: refItem.format || '',
      upc,
      categorie: baseMaitre[cleMaitre]?.categorie || 'upc_exact',
      magasins: {
        ...(baseMaitre[cleMaitre]?.magasins || {}),
        ...magasins
      }
    };
    ajoutes++;
  }

  console.log(`🏷️  [UPC] ${ajoutes} produits reliés avec certitude par code-barres exact !`);
  return ajoutes;
}

function extraireCandidatsCategorie(cataloguePropre, categorie, maxItems = 120) {
  const motsCat = normaliser(categorie).split(' ');
  const parMagasin = {};

  for (const mag of BANNIERES_BETA) {
    parMagasin[mag] = [];
    for (const item of (cataloguePropre[mag] || [])) {
      let match = motsCat.every(m => new RegExp(`(^|\\s)${m}s?(\\s|$)`).test(item.nomNorm));
      if (!match && categorie === 'confiture') {
        match = /\b(?:confitures?|marmelades?|gelees?)\b/.test(item.nomNorm) ||
          (/\btartinades?\b/.test(item.nomNorm) && /fraise|framboise|bleuet|cerise|abricot|peche|mure|mangue|orange|raisin|prune|figue|canneberge/.test(item.nomNorm));
      }
      if (!match) continue;
      parMagasin[mag].push(item);
    }
  }

  const selection = [];
  let index = 0;
  while (selection.length < maxItems) {
    let ajoute = false;
    for (const mag of BANNIERES_BETA) {
      if (parMagasin[mag][index]) {
        selection.push(parMagasin[mag][index]);
        ajoute = true;
        if (selection.length >= maxItems) break;
      }
    }
    if (!ajoute) break;
    index++;
  }

  return selection;
}

// ==========================================
// 3. REGROUPEMENT 100% LOCAL (AVEC COUPES/VARIANTES STRICTES)
// ==========================================
function signatureLocale(nomNorm) {
  const estBio = /\b(?:bio|biologique)\b/.test(nomNorm) ? 'bio' : '';
  const sansLactose = /\bsans\s+lactose\b/.test(nomNorm) ? 'sans_lactose' : '';
  const nonSale = /\bnon\s+sale\b/.test(nomNorm) ? 'non_sale' : (/\bsale\b/.test(nomNorm) ? 'sale' : '');
  const variantes = VARIANTES_CRITIQUES.filter(v => new RegExp(`(^|\\s)${v}s?(\\s|$)`).test(nomNorm)).join('+');

  let fmt = (nomNorm.match(/\b\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|un)\b/) || [])[0]?.replace(/\s+/g, '') || '';
  if (!fmt) {
    const mRoll = nomNorm.match(/\b(\d+)\s*(?:x\s*\d+|rouleaux?|rl)\b/);
    if (mRoll) fmt = mRoll[1] + 'un';
  }
  const pct = (nomNorm.match(/\b\d+(?:[.,]\d+)?%\b/) || [])[0] || '';

  const mots = nomNorm
    .split(' ')
    .filter(m => m.length >= 2 && !STOP_WORDS_LOCAL.has(m) && !MARQUES_MAISON.has(m))
    .filter(m => !/^(?:format|economique|rouleau|rouleaux|feuille|feuilles|pli|plis|epaisseur|epaisseurs|double|doubles|deux|triple|un|unite|unites|matelasses|matelasse|ultra)$/.test(m))
    .map(m => (m === 'tartinade' && /fraise|framboise|bleuet|cerise|abricot|peche|mure|mangue|orange|raisin|prune|figue|canneberge/.test(nomNorm) ? 'confiture' : m))
    .filter(m => !/^\d/.test(m))
    .map(m => (m.endsWith('s') && m.length > 3 ? m.slice(0, -1) : m));

  const base = Array.from(new Set(mots)).sort().join('_');
  if (!base || !fmt) return '';
  return [base, variantes, fmt, pct, estBio, sansLactose, nonSale].filter(Boolean).join('|');
}

function traiterCategorieLocal(cataloguePropre, baseMaitre, cat) {
  const candidats = extraireCandidatsCategorie(cataloguePropre, cat, 2000);
  const groupes = new Map();

  for (const item of candidats) {
    const sig = signatureLocale(item.nomNorm);
    if (!sig) continue;
    if (!groupes.has(sig)) groupes.set(sig, []);
    groupes.get(sig).push(item);
  }

  let ajoutes = 0;
  for (const items of groupes.values()) {
    let magasins = {};
    for (const item of items) {
      if (!magasins[item.magasin] || item.prix < magasins[item.magasin].prix) {
        magasins[item.magasin] = {
          nom: item.nom,
          prix: item.prix,
          enSpecial: item.enSpecial,
          image: item.image,
          prixUnitaire: item.prixUnitaire,
          cle_catalogue: item.cle_catalogue
        };
      }
    }

    magasins = filtrerPrixAberrants(magasins);
    if (Object.keys(magasins).length < 2) continue;

    const refItem = items.find(i => i.magasin === 'IGA') || items.slice().sort((a, b) => a.nom.length - b.nom.length)[0];
    const meilleurNom = refItem.nom;
    const cleMaitre = slugify(meilleurNom);
    if (!cleMaitre) continue;

    baseMaitre[cleMaitre] = {
      nom_maitre: meilleurNom,
      marque: refItem.marque || '',
      format: refItem.format || '',
      categorie: cat,
      magasins: {
        ...(baseMaitre[cleMaitre]?.magasins || {}),
        ...magasins
      }
    };
    ajoutes++;
  }

  fs.writeFileSync(CHEMIN_BASE, JSON.stringify(baseMaitre, null, 2), 'utf8');
  console.log(`⚡ [LOCAL] "${cat}" terminé : ${ajoutes} produits maîtres reliés (2+ magasins).`);
  return ajoutes;
}

// ==========================================
// 4. REGROUPEMENT IA (LOTS RÉDUITS À 120)
// ==========================================
async function appelerGeminiAvecRelance(prompt, maxEssais = 4) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;

  for (let essai = 1; essai <= maxEssais; essai++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });

      const data = await res.json();

      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        const estTemporaire = res.status === 429 || res.status === 503 || /high demand|overloaded|quota|rate/i.test(msg);
        if (estTemporaire && essai < maxEssais) {
          const delai = essai * 15;
          console.log(`⏳ Google occupé (${msg}). Nouvelle tentative dans ${delai}s (${essai}/${maxEssais})...`);
          await attendre(delai * 1000);
          continue;
        }
        throw new Error(msg);
      }

      const texte = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const propre = texte.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return JSON.parse(propre);
    } catch (err) {
      if (essai < maxEssais && /fetch|network|high demand|overloaded|429|503/i.test(err.message)) {
        const delai = essai * 15;
        console.log(`⏳ Erreur temporaire (${err.message}). Relance dans ${delai}s (${essai}/${maxEssais})...`);
        await attendre(delai * 1000);
        continue;
      }
      throw err;
    }
  }
  return [];
}

async function traiterCategorie(cataloguePropre, baseMaitre, cat) {
  const candidats = extraireCandidatsCategorie(cataloguePropre, cat, 120);
  console.log(`\n🔎 Catégorie "${cat}" : ${candidats.length} produits sélectionnés sur les 5 bannières.`);
  if (candidats.length < 2) return 0;

  const listeCompacte = candidats.map((c, idx) => `${idx}|${c.magasin}|${c.nom}`).join('\n');

  const prompt = `Tu es un expert des produits d'épicerie au Québec (IGA, Metro, Maxi, Super C, Provigo).
Voici une liste de produits de la catégorie "${cat}" au format "ID|MAGASIN|NOM".
Regroupe UNIQUEMENT les produits qui sont EXACTEMENT le même produit (même marque, même coupe/variété, même format) vendus dans AU MOINS 2 MAGASINS DIFFÉRENTS.

RÈGLES STRICTES :
- Ne regroupe JAMAIS deux coupes différentes (ex: poitrine de poulet vs coeurs de poulet vs cuisses).
- Ne regroupe JAMAIS un produit biologique/bio avec un produit régulier.
- Ne regroupe JAMAIS du lait/beurre/fromage de % différent (ex: 1% vs 2%, salé vs non salé, sans lactose vs régulier).
- Ne regroupe JAMAIS des formats différents (ex: 1 L vs 2 L, 12 un vs 18 un, 300 g vs 500 g).
- Ignore les faux positifs (ex: ne mets pas des biscuits au beurre dans "beurre", ni des croustilles au bacon dans "bacon", ni des nouilles au poulet dans "poulet").

Retourne UNIQUEMENT un tableau JSON valide avec ce format :
[
  {
    "nom_maitre": "Marque Nom propre du produit Format",
    "marque": "Marque",
    "format": "ex: 1 L",
    "ids": [0, 14, 28]
  }
]

Liste :
${listeCompacte}`;

  console.log('🤖 Envoi à Gemini...');
  const groupes = await appelerGeminiAvecRelance(prompt);
  if (!Array.isArray(groupes)) return 0;

  let ajoutes = 0;
  for (const g of groupes) {
    if (!g || !g.nom_maitre || !Array.isArray(g.ids)) continue;

    let magasins = {};
    for (const id of g.ids) {
      const item = candidats[id];
      if (!item || !BANNIERES_BETA.includes(item.magasin)) continue;
      if (!magasins[item.magasin] || item.prix < magasins[item.magasin].prix) {
        magasins[item.magasin] = {
          nom: item.nom,
          prix: item.prix,
          enSpecial: item.enSpecial,
          image: item.image,
          prixUnitaire: item.prixUnitaire,
          cle_catalogue: item.cle_catalogue
        };
      }
    }

    magasins = filtrerPrixAberrants(magasins);
    if (Object.keys(magasins).length < 2) continue;

    const cleMaitre = slugify(g.nom_maitre);
    if (!cleMaitre) continue;

    baseMaitre[cleMaitre] = {
      nom_maitre: g.nom_maitre.trim(),
      marque: (g.marque || '').trim(),
      format: (g.format || '').trim(),
      categorie: cat,
      magasins: {
        ...(baseMaitre[cleMaitre]?.magasins || {}),
        ...magasins
      }
    };
    ajoutes++;
  }

  fs.writeFileSync(CHEMIN_BASE, JSON.stringify(baseMaitre, null, 2), 'utf8');
  console.log(`✅ "${cat}" terminé : ${ajoutes} produits maîtres reliés (2+ magasins).`);
  return ajoutes;
}


// ==========================================
// 3b. REGROUPEMENT INTELLIGENT PAR (MARQUE + FORMAT) -> GEMINI
// ==========================================
const MARQUES_NATIONALES = [
  'oreo', 'christie', 'dare', 'ritz', 'ruffles', 'lays', 'doritos', 'tostitos', 'cheetos',
  'liberte', 'olympic', 'yoplait', 'danone', 'activia', 'astro', 'iogo', 'oikos',
  'natrel', 'lactantia', 'beatrice', 'quebon', 'fairlife', 'nutrilait', 'silk', 'earth own', 'almond breeze',
  'philadelphia', 'black diamond', 'saputo', 'tre stelle', 'p tit quebec', 'ptit quebec', 'brie', 'boursin', 'kraft',
  'olymel', 'lafleur', 'dubreton', 'maple lodge', 'maple leaf', 'schneiders', 'roma', 'st hubert', 'la cage', 'burnbrae', 'naturoeuf', 'lovo',
  'villaggio', 'bon matin', 'gadoua', 'pom', 'st methode', 'dempsters', 'wonder',
  'barilla', 'catelli', 'italpasta', 'primo', 'classico', 'hunts', 'heinz', 'hellmanns', 'frenchs', 'lea perrins', 'campbells', 'knorr', 'gallo', 'bertolli', 'clark',
  'oasis', 'tropicana', 'simply', 'minute maid', 'coca cola', 'pepsi', 'canada dry', 'schweppes', 'perrier', 'san pellegrino', 'evian', 'gatorade',
  'nescafe', 'folgers', 'maxwell house', 'lavazza', 'tim hortons', 'keurig', 'tassimo', 'starbucks', 'van houtte',
  'kelloggs', 'post', 'quaker', 'general mills', 'nature valley', 'cheerios',
  'cashmere', 'charmin', 'royale', 'cottonelle', 'scotties', 'bounty', 'kleenex', 'tide', 'gain', 'dawn', 'cascade', 'colgate', 'crest', 'dove', 'nivea'
];

function detecterMarqueCanonique(item) {
  const mBrut = normaliser(item.marque || '');
  if (mBrut && !MARQUES_MAISON.has(mBrut)) {
    const trouve = MARQUES_NATIONALES.find(m => mBrut === m || mBrut.includes(m));
    if (trouve) return trouve;
    if (mBrut.length >= 3) return mBrut;
  }
  const t = ` ${item.nomNorm} `;
  return MARQUES_NATIONALES.find(m => t.includes(` ${m} `)) || '';
}

function extraireFormatCanonique(item) {
  const sources = [String(item.format || '').toLowerCase(), String(item.nom || '').toLowerCase()];
  for (const s of sources) {
    if (!s) continue;
    const m = s.match(/\b(\d+(?:[.,]\d+)?)\s*(ml|l|g|kg|un)\b/);
    if (m) return `${m[1].replace(',', '.')}${m[2]}`;
  }
  return '';
}

function construireGroupesMarqueFormat(cataloguePropre, filtreMarque = '') {
  const buckets = new Map();
  const filtreNorm = normaliser(filtreMarque);

  for (const mag of BANNIERES_BETA) {
    for (const item of (cataloguePropre[mag] || [])) {
      const marque = detecterMarqueCanonique(item);
      if (!marque) continue;
      if (filtreNorm && !marque.includes(filtreNorm)) continue;

      const format = extraireFormatCanonique(item);
      if (!format) continue;

      const cle = `${marque}|${format}`;
      if (!buckets.has(cle)) buckets.set(cle, []);
      buckets.get(cle).push(item);
    }
  }

  // Garder seulement les groupes présents dans AU MOINS 2 magasins différents
  const multiMagasins = [];
  for (const [cle, items] of buckets.entries()) {
    const mags = new Set(items.map(i => i.magasin));
    if (mags.size < 2) continue;

    // Dédupliquer les titres identiques dans le même magasin (garder le moins cher)
    const uniques = new Map();
    for (const it of items) {
      const k = `${it.magasin}|${it.nomNorm}`;
      if (!uniques.has(k) || it.prix < uniques.get(k).prix) {
        uniques.set(k, it);
      }
    }
    const liste = Array.from(uniques.values());
    if (liste.length > 35) continue; // trop large pour un seul groupe propre
    multiMagasins.push({ cle, items: liste });
  }

  return multiMagasins;
}

async function traiterParMarqueGemini(cataloguePropre, baseMaitre, filtreMarque = '') {
  const groupesCandidats = construireGroupesMarqueFormat(cataloguePropre, filtreMarque);
  console.log(`\n🎯 [PAR MARQUE] ${groupesCandidats.length} groupes (marque + format) présents dans 2+ bannières.`);
  if (groupesCandidats.length === 0) return 0;

  // Faire des lots compacts de ~120 items max par appel Gemini
  const lots = [];
  let lotCourant = [];
  let nbItemsLot = 0;

  for (const g of groupesCandidats) {
    if (lotCourant.length > 0 && (nbItemsLot + g.items.length > 120 || lotCourant.length >= 16)) {
      lots.push(lotCourant);
      lotCourant = [];
      nbItemsLot = 0;
    }
    lotCourant.push(g);
    nbItemsLot += g.items.length;
  }
  if (lotCourant.length > 0) lots.push(lotCourant);

  console.log(`📦 ${lots.length} appel(s) Gemini compact(s) à effectuer.`);

  let totalAjoutes = 0;
  for (let i = 0; i < lots.length; i++) {
    const lot = lots[i];
    const itemsIndexes = [];
    const blocsTexte = [];

    for (const g of lot) {
      const lignes = [];
      for (const it of g.items) {
        const id = itemsIndexes.length;
        itemsIndexes.push(it);
        lignes.push(`${id}|${it.magasin}|${it.nom}`);
      }
      blocsTexte.push(`[GROUPE ${g.cle}]\n${lignes.join('\n')}`);
    }

    const prompt = `Tu es un expert des produits d'épicerie au Québec (IGA, Metro, Maxi, Super C, Provigo).
Chaque groupe ci-dessous contient des produits de la MÊME MARQUE et du MÊME FORMAT au format "ID|MAGASIN|NOM".
Les bannières écrivent souvent le MÊME produit différemment (ex: "Oreo Biscuits-sandwichs au chocolat, L'original 270 g" === "Christie Oreo Original 270 g", ou "Liberté Méditerranée 9% noix de coco" === "Liberté Méditerranéen 9% à la noix de coco").

Regroupe UNIQUEMENT les produits qui sont EXACTEMENT le même produit (même saveur/variété, même %) vendus dans AU MOINS 2 MAGASINS DIFFÉRENTS.
RÈGLES STRICTES :
- Ne mélange JAMAIS deux saveurs différentes (ex: chocolat vs vanille, original vs doré, fraise vs bleuet).
- Ne mélange JAMAIS deux % de gras différents (ex: 1% vs 2%, 0% vs 9%).
- Ne mélange JAMAIS régulier vs sans lactose / bio / réduit en sucre / sans sel.
- Ne crée JAMAIS un groupe à l'intérieur d'un seul magasin.

Retourne UNIQUEMENT un tableau JSON valide :
[
  {
    "nom_maitre": "Marque Nom propre et clair du produit Format",
    "marque": "Marque",
    "format": "ex: 270 g",
    "ids": [0, 3, 7]
  }
]

${blocsTexte.join('\n\n')}`;

    console.log(`🤖 Lot ${i + 1}/${lots.length} (${itemsIndexes.length} produits)...`);
    try {
      const reponses = await appelerGeminiAvecRelance(prompt);
      if (!Array.isArray(reponses)) continue;

      let ajoutesLot = 0;
      for (const grp of reponses) {
        if (!grp || !grp.nom_maitre || !Array.isArray(grp.ids)) continue;

        let magasins = {};
        for (const id of grp.ids) {
          const item = itemsIndexes[id];
          if (!item || !BANNIERES_BETA.includes(item.magasin)) continue;
          if (!magasins[item.magasin] || item.prix < magasins[item.magasin].prix) {
            magasins[item.magasin] = {
              nom: item.nom,
              prix: item.prix,
              enSpecial: item.enSpecial,
              image: item.image,
              prixUnitaire: item.prixUnitaire,
              cle_catalogue: item.cle_catalogue
            };
          }
        }

        magasins = filtrerPrixAberrants(magasins);
        if (Object.keys(magasins).length < 2) continue;

        const cleMaitre = slugify(grp.nom_maitre);
        if (!cleMaitre) continue;

        baseMaitre[cleMaitre] = {
          nom_maitre: grp.nom_maitre.trim(),
          marque: (grp.marque || '').trim(),
          format: (grp.format || '').trim(),
          categorie: baseMaitre[cleMaitre]?.categorie || 'par_marque_ia',
          magasins: {
            ...(baseMaitre[cleMaitre]?.magasins || {}),
            ...magasins
          }
        };
        ajoutesLot++;
        totalAjoutes++;
      }

      fs.writeFileSync(CHEMIN_BASE, JSON.stringify(baseMaitre, null, 2), 'utf8');
      console.log(`   ✅ Lot ${i + 1}/${lots.length} : ${ajoutesLot} produits maîtres reliés.`);
      if (i < lots.length - 1) await attendre(2500);
    } catch (err) {
      console.error(`   ⚠️ Erreur lot ${i + 1} : ${err.message}`);
    }
  }

  console.log(`🎉 [PAR MARQUE] Terminé : ${totalAjoutes} produits maîtres reliés/mis à jour.`);
  return totalAjoutes;
}


// ==========================================
// 3c. FICHES GÉNÉRIQUES VIANDES FRAÎCHES & VIANDES FROIDES ($/kg ou $/100 g)
// ==========================================
const PROFILS_VIANDES = [
  {
    id: 'generique_poitrine_poulet_kg',
    nom: 'Poitrine de poulet désossée (comparée au kg)',
    unite: 'kg',
    inclure: [/\bpoitrines?\b/, /\bpoulet\b/, /\bdesossee?s?\b/],
    exclure: [/\b(marinee?s?|souvlaki|pan{1,2}ee?s?|lanieres?|pepites?|croquettes?|entierement\s+cuit|cuites?|flamingo|avec\s+os|avec\s+dos|non\s+desossee?s?|surgelees?|congelees?|farcie?s?|epi|epices?|bbq|sauce|salade|sandwich|wrap|soupe|bouillon|pate|saucisses?|charcuterie|tranchee?s?|fumees?|rotie?s?|la cage|st hubert|coeurs?|foies?|gesiers?)\b/],
    minKg: 7, maxKg: 45
  },
  {
    id: 'generique_cuisses_poulet_kg',
    nom: 'Cuisses de poulet (comparées au kg)',
    unite: 'kg',
    inclure: [/\bcuisses?\b/, /\bpoulet\b/],
    exclure: [/\b(marinee?s?|souvlaki|panees?|surgelees?|congelees?|sauce|soupe|bouillon|pate|la cage|st hubert|coeurs?|foies?)\b/],
    minKg: 2, maxKg: 30
  },
  {
    id: 'generique_pilons_poulet_kg',
    nom: 'Pilons de poulet (comparés au kg)',
    unite: 'kg',
    inclure: [/\bpilons?\b/, /\bpoulet\b/],
    exclure: [/\b(marinee?s?|souvlaki|panees?|surgelees?|congelees?|sauce|bbq|la cage|st hubert)\b/],
    minKg: 2, maxKg: 25
  },
  {
    id: 'generique_boeuf_hache_maigre_kg',
    nom: 'Bœuf haché maigre (comparé au kg)',
    unite: 'kg',
    inclure: [/\bboeuf\b/, /\bhache\b/, /\bmaigre\b/],
    exclure: [/\b(extra\s+maigre|mi\s+maigre|burger|boulettes?|sauce|pate|lasagne|chili|surgele|vegetarien|simili)\b/],
    minKg: 4, maxKg: 35
  },
  {
    id: 'generique_boeuf_hache_mi_maigre_kg',
    nom: 'Bœuf haché mi-maigre (comparé au kg)',
    unite: 'kg',
    inclure: [/\bboeuf\b/, /\bhache\b/, /\bmi\s+maigre\b/],
    exclure: [/\b(burger|boulettes?|sauce|pate|lasagne|chili|surgele)\b/],
    minKg: 3, maxKg: 30
  },
  {
    id: 'generique_cotelettes_porc_kg',
    nom: 'Côtelettes de porc (comparées au kg)',
    unite: 'kg',
    inclure: [/\bcotelettes?\b/, /\bporc\b/],
    exclure: [/\b(marinee?s?|sauce|surgele|bbq)\b/],
    minKg: 3, maxKg: 30
  },
  {
    id: 'generique_jambon_tranche_100g',
    nom: 'Jambon tranché / viandes froides (comparé au 100 g)',
    unite: '100g',
    inclure: [/\bjambon\b/, /\b(tranche|tranches|foret noire|fume|cuisine|charcuterie|deli)\b/],
    exclure: [/\b(cretons?|pizza|soupe|bouillon|pate|croissant|sandwich|quiche|sauce|toupie|cube|des|os|fesse|picnic)\b/],
    min100g: 0.8, max100g: 7.5
  },
  {
    id: 'generique_dinde_tranchee_100g',
    nom: 'Poitrine de dinde tranchée / viandes froides (comparée au 100 g)',
    unite: '100g',
    inclure: [/\bdinde\b/, /\b(tranche|tranches|fume|fumee|rotie|roti|deli|charcuterie)\b/],
    exclure: [/\b(saucisses?|pizza|soupe|bouillon|hache|burger|entier|entiere|sandwich)\b/],
    min100g: 0.9, max100g: 8.5
  },
  {
    id: 'generique_salami_100g',
    nom: 'Salami tranché (comparé au 100 g)',
    unite: '100g',
    inclure: [/\bsalami\b/],
    exclure: [/\b(pizza|sandwich|craquelin|batonnet|snack|trio|plateau)\b/],
    min100g: 0.8, max100g: 8.5
  },
  {
    id: 'generique_pepperoni_100g',
    nom: 'Pepperoni tranché (comparé au 100 g)',
    unite: '100g',
    inclure: [/\bpepperoni\b/],
    exclure: [/\b(pizza|bagel|sandwich|croissant|pochette|batonnet|pate|sauce|soupe|surgele)\b/],
    min100g: 0.8, max100g: 8.5
  },
  {
    id: 'generique_oeufs_gros_12',
    nom: 'Œufs blancs gros 12 un (marque maison / équivalent)',
    unite: 'paquet',
    inclure: [/\boeufs?\b/, /\b12\b/, /(?:\b(?:gros|blancs?|large)\b|\bsans\s+nom\b)/],
    exclure: [/\b(bruns?|buns?|bio|biologiques?|omega|liberte\w*|extra[\s-]*gros|moyens?|petits?|caille|liquide|chocolat|creme|sucre|pate|mayonnaise|salade|sandwich|muffin|burrito|quiche|omelette)\b/],
    minPrix: 2.5, maxPrix: 6.5
  }
];

function extrairePrixAuKg(item) {
  const pu = String(item.prixUnitaire || '').replace(/\u00a0/g, ' ').toLowerCase();
  // 1. Prix explicite par 100 g
  const m100 = pu.match(/(\d+[.,]\d{1,2})\s*\$?\s*(?:\/|par)\s*100\s*g/);
  if (m100) return parseFloat(m100[1].replace(',', '.')) * 10;
  // 2. Prix explicite par kg
  const mKg = pu.match(/(\d+[.,]\d{1,2})\s*\$?\s*(?:\/|par)\s*kg/);
  if (mKg) return parseFloat(mKg[1].replace(',', '.'));
  // 3. Prix explicite par lb
  const mLb = pu.match(/(\d+[.,]\d{1,2})\s*\$?\s*(?:\/|par)\s*(?:lb|livre)/);
  if (mLb) return parseFloat(mLb[1].replace(',', '.')) * 2.20462;
  // 4. Calculer à partir du format dans le titre (ex: 400 g, 1,2 kg)
  const nom = String(item.nom || '').toLowerCase();
  const mG = nom.match(/\b(\d+(?:[.,]\d+)?)\s*g\b/);
  if (mG) {
    const g = parseFloat(mG[1].replace(',', '.'));
    if (g >= 50 && g <= 5000) return (item.prix / g) * 1000;
  }
  const mKgNom = nom.match(/\b(\d+(?:[.,]\d+)?)\s*kg\b/);
  if (mKgNom) {
    const kg = parseFloat(mKgNom[1].replace(',', '.'));
    if (kg >= 0.2 && kg <= 10) return item.prix / kg;
  }
  return null;
}

function genererFichesViandes(cataloguePropre, baseMaitre) {
  let ajoutes = 0;
  console.log('\n🥩 [VIANDES & CHARCUTERIE] Génération des fiches génériques au $/kg et $/100 g...');

  for (const profil of PROFILS_VIANDES) {
    const meilleurs = {};
    for (const mag of BANNIERES_BETA) {
      for (const item of (cataloguePropre[mag] || [])) {
        const normTest = String(item.nomNorm || '').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
        if (!profil.inclure.every(rx => rx.test(normTest))) continue;
        if (profil.exclure.some(rx => rx.test(normTest))) continue;

        let prixRef = null;
        let nomAffiche = '';
        let puAffiche = '';
        if (profil.unite === 'paquet') {
          const p = Number(item.prix);
          if (!p || isNaN(p) || p < profil.minPrix || p > profil.maxPrix) continue;
          prixRef = parseFloat(p.toFixed(2));
          nomAffiche = item.nom;
          puAffiche = `${(prixRef / 12).toFixed(2)} $ / œuf`;
        } else {
          const prixKg = extrairePrixAuKg(item);
          if (!prixKg || isNaN(prixKg)) continue;
          if (profil.unite === 'kg') {
            if (prixKg < profil.minKg || prixKg > profil.maxKg) continue;
            prixRef = parseFloat(prixKg.toFixed(2));
            nomAffiche = `${item.nom} (${prixRef.toFixed(2)} $/kg)`;
            puAffiche = `${prixRef.toFixed(2)} $ / kg • Paquet : ${item.prix.toFixed(2)} $`;
          } else {
            const p100 = prixKg / 10;
            if (p100 < profil.min100g || p100 > profil.max100g) continue;
            prixRef = parseFloat(p100.toFixed(2));
            nomAffiche = `${item.nom} (${prixRef.toFixed(2)} $/100 g)`;
            puAffiche = `${prixRef.toFixed(2)} $ / 100 g • Paquet : ${item.prix.toFixed(2)} $`;
          }
        }
        if (!meilleurs[mag] || prixRef < meilleurs[mag].prix) {
          meilleurs[mag] = {
            nom: nomAffiche,
            prix: prixRef,
            enSpecial: item.enSpecial,
            image: item.image,
            prixUnitaire: puAffiche,
            cle_catalogue: item.cle_catalogue
          };
        }
      }
    }

    const nb = Object.keys(meilleurs).length;
    if (nb >= 2) {
      baseMaitre[profil.id] = {
        nom_maitre: profil.nom,
        marque: '',
        format: profil.unite === 'kg' ? '1 kg' : (profil.unite === '100g' ? '100 g' : '12 un'),
        categorie: profil.unite === 'kg' ? 'viande_fraiche_kg' : (profil.unite === '100g' ? 'viande_froide_100g' : 'essentiel_generique'),
        magasins: meilleurs
      };
      const resume = Object.entries(meilleurs).map(([m, i]) => `${m}: ${i.prix.toFixed(2)}$`).join(' | ');
      console.log(`   ✅ ${profil.nom} (${nb} mag.) -> ${resume}`);
      ajoutes++;
    } else {
      console.log(`   • ${profil.nom} : seulement ${nb} magasin(s) trouvé(s)`);
    }
  }

  fs.writeFileSync(CHEMIN_BASE, JSON.stringify(baseMaitre, null, 2), 'utf8');
  console.log(`🥩 Terminé : ${ajoutes} fiches génériques viandes & charcuterie enregistrées dans base_maitre.json.`);
  return ajoutes;
}

(async () => {
  const catalogue = chargerCatalogue();
  const cataloguePropre = construireCatalogueNormalise(catalogue);

  console.log('📊 Bilan du nettoyage par bannière :');
  for (const mag of BANNIERES_BETA) {
    console.log(`   • ${mag} : ${cataloguePropre[mag].length} produits propres`);
  }

  fs.writeFileSync(CHEMIN_CATALOGUE_PROPRE, JSON.stringify(cataloguePropre, null, 2), 'utf8');
  console.log(`💾 Catalogue nettoyé sauvegardé dans catalogue_normalise.json`);

  if (MODE_NETTOYAGE_SEUL) {
    console.log('✨ Mode --nettoyer-seul terminé.');
    return;
  }

  const baseMaitre = chargerBaseMaitre();

  // Étape 1 : Regroupement exact par code-barres (UPC/GTIN)
  regrouperParUPC(cataloguePropre, baseMaitre);
  fs.writeFileSync(CHEMIN_BASE, JSON.stringify(baseMaitre, null, 2), 'utf8');

  const argsFiltres = process.argv.slice(2).filter(a => !a.startsWith('--'));

  if (MODE_VIANDES) {
    genererFichesViandes(cataloguePropre, baseMaitre);
  } else if (MODE_PAR_MARQUE) {
    const filtre = argsFiltres.join(' ').trim();
    console.log(`\n🚀 Démarrage mode --par-marque${filtre ? ` (filtre: "${filtre}")` : ''} — Base actuelle : ${Object.keys(baseMaitre).length} produits maîtres.`);
    await traiterParMarqueGemini(cataloguePropre, baseMaitre, filtre);
  } else {
    const liste = argsFiltres.length > 0 ? [argsFiltres.join(' ').trim()] : CATEGORIES;
    console.log(`\n🚀 Démarrage regroupement (${liste.length} catégorie(s)) — Base actuelle : ${Object.keys(baseMaitre).length} produits maîtres.`);

    for (const cat of liste) {
      try {
        if (MODE_LOCAL) {
          traiterCategorieLocal(cataloguePropre, baseMaitre, cat);
        } else {
          await traiterCategorie(cataloguePropre, baseMaitre, cat);
          if (liste.length > 1) await attendre(4000);
        }
      } catch (err) {
        console.error(`⚠️ Erreur sur "${cat}" : ${err.message}`);
      }
    }
  }

  console.log(`\n🎉 Terminé ! Total dans base_maitre.json : ${Object.keys(baseMaitre).length} produits maîtres.`);
})();