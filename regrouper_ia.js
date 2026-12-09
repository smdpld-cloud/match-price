const fs = require('fs');
const path = require('path');

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

if (!API_KEY) {
  console.error('❌ Clé API manquante ! Lance d\'abord : $env:GEMINI_API_KEY="TA_CLE_ICI"');
  process.exit(1);
}

const CATEGORIES = [
  // Déjà faites / à compléter
  'cereales',
  // Viandes & poissons
  'poulet', 'boeuf', 'porc', 'jambon', 'saucisse', 'saumon', 'thon', 'crevette',
  // Produits laitiers & oeufs
  'fromage', 'yogourt', 'creme', 'margarine', 'oeufs',
  // Boulangerie
  'pain', 'bagel', 'tortilla', 'muffin',
  // Garde-manger
  'pates', 'spaghetti', 'riz', 'sauce', 'soupe', 'huile', 'ketchup', 'mayonnaise',
  'beurre arachide', 'confiture', 'farine', 'sucre', 'sirop',
  // Boissons & collations
  'cafe', 'jus', 'boisson', 'eau', 'croustilles', 'chocolat', 'craquelins',
  // Surgelés
  'pizza', 'frites', 'creme glacee',
  // Ménage & hygiène
  'papier hygienique', 'essuie tout', 'detergent', 'savon', 'dentifrice', 'shampooing'
];

const CHEMIN_CATALOGUE = path.join(__dirname, 'catalogue.json');
const CHEMIN_BASE = path.join(__dirname, 'base_maitre.json');

function normaliser(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(str) {
  return normaliser(str).replace(/\s+/g, '_').slice(0, 70);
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

function extraireCandidatsCategorie(catalogue, categorie) {
  const motsCat = normaliser(categorie).split(' ');
  const parMagasin = {};

  for (const [cle, prod] of Object.entries(catalogue)) {
    const offres = prod.offres || {};
    for (const [mag, info] of Object.entries(offres)) {
      const nom = info.nom || prod.nom || '';
      const prix = Number(info.prix);
      if (!nom || !prix || isNaN(prix) || prix <= 0) continue;

      const nomNorm = normaliser(nom);
      const match = motsCat.every(m => new RegExp(`(^|\\s)${m}s?(\\s|$)`).test(nomNorm));
      if (!match) continue;

      if (!parMagasin[mag]) parMagasin[mag] = [];
      parMagasin[mag].push({
        cle_catalogue: cle,
        magasin: mag,
        nom: nom.trim(),
        prix,
        enSpecial: Boolean(info.enSpecial),
        image: info.image || '',
        prixUnitaire: info.prixUnitaire || ''
      });
    }
  }

  // Équilibre les magasins jusqu'à 350 produits max pour ne pas saturer le prompt
  const magasins = Object.keys(parMagasin);
  const selection = [];
  let index = 0;
  while (selection.length < 350) {
    let ajoute = false;
    for (const mag of magasins) {
      if (parMagasin[mag][index]) {
        selection.push(parMagasin[mag][index]);
        ajoute = true;
        if (selection.length >= 350) break;
      }
    }
    if (!ajoute) break;
    index++;
  }

  return selection;
}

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

async function traiterCategorie(catalogue, baseMaitre, cat) {
  const candidats = extraireCandidatsCategorie(catalogue, cat);
  console.log(`\n🔎 Catégorie "${cat}" : ${candidats.length} produits trouvés.`);
  if (candidats.length < 2) return 0;

  const listeCompacte = candidats.map((c, idx) => `${idx}|${c.magasin}|${c.nom}`).join('\n');

  const prompt = `Tu es un expert des produits d'épicerie au Québec.
Voici une liste de produits de la catégorie "${cat}" au format "ID|MAGASIN|NOM".
Regroupe UNIQUEMENT les produits qui sont EXACTEMENT le même produit (même marque, même variété, même format) vendus dans AU MOINS 2 MAGASINS DIFFÉRENTS.
Ignore les faux positifs (ex: ne regroupe pas des saveurs ou ingrédients comme des biscuits au beurre dans "beurre", ni des miettes de bacon dans "bacon").

Retourne UNIQUEMENT un tableau JSON valide avec ce format :
[
  {
    "nom_maitre": "Marque Nom propre du produit Format",
    "marque": "Marque",
    "format": "ex: 375 g",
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

    const magasins = {};
    for (const id of g.ids) {
      const item = candidats[id];
      if (!item) continue;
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

(async () => {
  const catalogue = chargerCatalogue();
  const baseMaitre = chargerBaseMaitre();
  const argCat = process.argv.slice(2).join(' ').trim();
  const liste = argCat ? [argCat] : CATEGORIES;

  console.log(`🚀 Démarrage (${liste.length} catégorie(s)) — Base actuelle : ${Object.keys(baseMaitre).length} produits maîtres.`);

  for (const cat of liste) {
    try {
      await traiterCategorie(catalogue, baseMaitre, cat);
      // Petite pause entre les catégories pour rester sous les limites de Google
      if (liste.length > 1) await attendre(4000);
    } catch (err) {
      console.error(`⚠️ Erreur sur "${cat}" : ${err.message}`);
    }
  }

  console.log(`\n🎉 Terminé ! Total dans base_maitre.json : ${Object.keys(baseMaitre).length} produits maîtres.`);
})();