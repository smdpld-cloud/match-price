const express = require('express');
const fs = require('fs');
const path = require('path');
const app = express();

app.use(express.json());

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const magasinsPrincipaux = ['Super C', 'Maxi', 'Walmart', 'IGA', 'Metro', 'Provigo', 'Costco'];

let catalogueEnMemoire = {};
try {
  catalogueEnMemoire = JSON.parse(fs.readFileSync('catalogue.json', 'utf-8'));
  console.log(`📚 Catalogue chargé en mémoire : ${Object.keys(catalogueEnMemoire).length} entrées`);
} catch {
  console.log('⚠️ catalogue.json introuvable ou vide au démarrage.');
}

const marquesConnues = new Set([
  'olymel', 'lafleur', 'sans', 'nom', 'great', 'value', 'selection',
  'compliments', 'irresistibles', 'natrel', 'lactantia', 'quebon',
  'kraft', 'saputo', 'dempster', 'pom', 'gadoua', 'sealtest', 'beatrice',
  'barilla', 'catelli', 'primo', 'knorr', 'campbell', 'campbells', 'st', 'methode',
  'oikos', 'liberte', 'activia', 'astro', 'danone', 'iogo', 'nutrinor',
  'villaggio', 'bon', 'matin', 'country', 'harvest', 'cracker', 'barrel',
  'black', 'diamond', "p'tit", 'ptit', 'quebec', 'dubreton', 'maple', 'leaf', 'lodge',
  'kirkland', 'signature'
]);

function normaliser(texte) {
  return (texte || '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\blean\b/g, 'maigre')
    .replace(/\b(\d+(?:\.\d+)?)\s*litres?\b/g, '$1l')
    .replace(/\b2000\s*ml\b/g, '2l')
    .replace(/\b4000\s*ml\b/g, '4l')
    .replace(/\b1000\s*ml\b/g, '1l')
    .replace(/\b1000\s*g\b/g, '1kg')
    .replace(/(\d)\.0+\s*(l|kg)\b/g, '$1$2')
    .replace(/(\d)\s*(%|l|ml|g|kg|un|lb|pk)\b/g, '$1$2')
    .replace(/[^a-z0-9%.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function corrigerMot(mot) {
  return mot
    .replace(/^yaourt/, 'yogourt')
    .replace(/^celerie$/, 'celeri')
    .replace(/^seleri$/, 'celeri')
    .replace(/^brocolli$/, 'brocoli')
    .replace(/^spagetti$/, 'spaghetti')
    .replace(/s$/, '');
}

// RÈGLE 1 & 2 : Chaque mot, marque, pourcentage et format précisé par le client est OBLIGATOIRE
function contientTousLesMotsStrict(requete, texteProduit) {
  const motsReq = normaliser(requete).split(' ').filter(Boolean);
  const motsTitre = normaliser(texteProduit).split(' ').filter(Boolean);
  if (motsReq.length === 0) return false;

  const estRequeteOeufs = motsReq.some(m => m === 'oeuf' || m === 'oeufs');

  return motsReq.every(mr => {
    if (mr === 'oeuf' || mr === 'oeufs') {
      return motsTitre.some(mt => mt === 'oeuf' || mt === 'oeufs');
    }
    // Nombre pur (ex: "12" dans "oeufs 12") -> accepte "12", "12un", "12gros" ou "douzaine" pour les oeufs
    if (/^\d+$/.test(mr)) {
      const matchNombre = motsTitre.some(mt => mt === mr || new RegExp(`^${mr}[a-z]+$`).test(mt));
      if (matchNombre) return true;
      if (mr === '12' && estRequeteOeufs) {
        return motsTitre.some(mt => mt === 'douzaine' || mt === '1douz');
      }
      return false;
    }
    // Nombre avec unité (ex: "2l", "2%", "454g")
    if (/^\d/.test(mr)) {
      return motsTitre.some(mt => mt === mr);
    }
    const r = corrigerMot(mr);
    return motsTitre.some(mt => {
      const t = corrigerMot(mt);
      return t === r || (r.length >= 4 && t.startsWith(r));
    });
  });
}

function estCoherent(requete, titreProduit) {
  const titreFrancais = (titreProduit || '').split('|')[0];
  const q = normaliser(requete);
  const t = normaliser(titreFrancais);
  const motsReq = q.split(' ').filter(Boolean);
  if (motsReq.length === 0) return true;

  if (!contientTousLesMotsStrict(q, t)) return false;

  for (const mr of motsReq) {
    if (mr.length >= 3 && !/^\d/.test(mr) && mr !== 'sans' && mr !== 'non') {
      const regexNegation = new RegExp(`\\b(non|sans)\\s+${mr}\\b`);
      if (regexNegation.test(t) && !regexNegation.test(q)) {
        return false;
      }
    }
  }

  const motPrincipal = motsReq.find(m => m.length > 2 && !/^\d/.test(m) && !marquesConnues.has(m)) || motsReq[0];
  const racine = corrigerMot(motPrincipal);

  const interditsGlobaux = [
    'chien', 'chiens', 'chat', 'chats', 'whiskas', 'pedigree', 'friskies', 'purina',
    'vegetal', 'vegetale', 'vegetaux', 'vegetalien', 'vegan', 'sans viande', 'simili',
    'antisudorifique', 'deodorant', 'shampooing', 'savon',
    'chocolat', 'chocolats', 'cacao', 'bonbon', 'bonbons', 'kinder', 'cadbury', 'surprise', 'milk2go',
    'yogourt', 'yogourts', 'yaourt', 'fromage', 'creme glacee', 'sorbet', 'pouding',
    'cereal', 'cereale', 'cereales', 'gruau', 'barre', 'barres',
    'saucisse', 'saucisses', 'feuillete', 'feuilletes', 'tourtiere', 'lasagne', 'pizza',
    'quiche', 'croquette', 'croquettes', 'pepite', 'pepites', 'soupe', 'potage',
    'salade', 'sandwich', 'wrap', 'burger', 'croustille', 'croustilles', 'chips',
    'craquelin', 'craquelins', 'biscuit', 'biscuits', 'gateau', 'tarte', 'muffin',
    'collation', 'collations', 'compote', 'puree', 'confiture', 'tartinade', 'sirop',
    'jus', 'boisson', 'nectar', 'smoothie', 'milkshake', 'cafe', 'the',
    'sauce', 'trempette', 'vinaigrette', 'bouillon', 'assaisonnement', 'epice', 'epices',
    'margarine', 'becel'
  ];
  for (const mot of interditsGlobaux) {
    // Provigo nomme souvent le lait "Boisson laitière / Lait 2%", donc on autorise "boisson" quand on cherche du lait
    if (mot === 'boisson' && racine === 'lait' && /\blait\b/.test(t)) continue;
    if (!q.includes(mot) && new RegExp(`\\b${mot}\\b`).test(t)) return false;
  }

  if (!/\bou\b/.test(q) && /\bou\b/.test(t)) return false;

  const regexPrepositionAvant = new RegExp(`\\b(au|aux|a la|a l|avec|saveur|gout|pour)\\b.*\\b${racine}`);
  if (regexPrepositionAvant.test(t) && !/\b(au|aux|a la|a l|avec|saveur|gout|pour)\b/.test(q)) {
    return false;
  }

  const regexEt = new RegExp(`\\bet\\s+${racine}`);
  if (regexEt.test(t) && !regexEt.test(q)) {
    return false;
  }

  const matchDerive = t.match(new RegExp(`\\b${racine}s?\\s+(de|d)\\s+([a-z]+)`));
  if (matchDerive) {
    const qual = matchDerive[2];
    const qualValides = ['vache', 'ferme', 'poule', 'poules', 'table', 'boulangerie', 'menage', 'fume', 'tranche', 'erable', 'ble', 'semoule', 'porc', 'mer', 'terre', 'serre', 'champs'];
    if (!qualValides.includes(qual) && !q.includes(qual)) {
      return false;
    }
  }

  const matchContenant = t.match(new RegExp(`\\b([a-z0-9%]+)\\s+(de|d)\\s+${racine}`));
  if (matchContenant && !t.startsWith(racine)) {
    const avant = matchContenant[1];
    const contenantsValides = ['coeur', 'coeurs', 'branche', 'branches', 'botte', 'poitrine', 'poitrines', 'cuisse', 'cuisses', 'filet', 'filets', 'sac', 'sacs', 'boite', 'bouteille', 'paquet', 'tranche', 'tranches', 'douzaine', 'brique', 'pot', 'pinte', 'carton', 'grappe'];
    if (!contenantsValides.includes(avant) && !q.includes(avant)) {
      return false;
    }
  }

  if (racine === 'lait') {
    const fauxLaits = ['evapore', 'condense', 'poudre', 'babeurre', 'infantile'];
    if (!fauxLaits.some(f => q.includes(f)) && fauxLaits.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;

    const pctReq = motsReq.find(m => /^\d+(?:\.\d+)?%$/.test(m));
    if (pctReq) {
      const pctsTitre = t.match(/\b\d+(?:\.\d+)?%/g) || [];
      if (pctsTitre.length > 0 && !pctsTitre.includes(pctReq)) return false;
      if (pctReq !== '0%' && /\becreme\b/.test(t) && !/\bpartiellement\b/.test(t)) return false;
    }
  }

  if (racine === 'beurre') {
    const fauxBeurres = ['clarifie', 'ghee', 'arachide', 'amande', 'noisette', 'cacao', 'karite'];
    if (!fauxBeurres.some(f => q.includes(f)) && fauxBeurres.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;
  }

  if (racine === 'celeri') {
    if (!q.includes('rave') && /\brave\b/.test(t)) return false;
  }

  if (racine === 'poitrine' || racine === 'poulet') {
    const charcuteries = ['tranche', 'tranchee', 'fume', 'fumee', 'cuit', 'cuite', 'fondue', 'raclette'];
    if (!charcuteries.some(f => q.includes(f)) && charcuteries.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;
  }

  if (racine === 'pain') {
    const painsSpeciaux = ['hamburger', 'hamburgers', 'hot dog', 'kaiser', 'pita', 'naan', 'bagel', 'baguette', 'brioche', 'croissant', 'muffin', 'tortilla', 'grille', 'banane', 'raisin'];
    if (!painsSpeciaux.some(f => q.includes(f)) && painsSpeciaux.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;
  }

  if (q === 'chou' || q === 'choux') {
    if (t.includes('chou fleur') || t.includes('bruxelles')) return false;
  }

  return true;
}

function prixEstValide(prix, nomProduit) {
  const p = parseFloat(prix);
  if (!p || p < 0.25) return false;
  if (p < 1.0 && /\b\d+(l|kg)\b/i.test(normaliser(nomProduit || ''))) return false;
  return true;
}

function trierOffres(offres, requete) {
  const q = normaliser(requete);
  const cherchePommesEnSac = /\bpommes\b/.test(q) && !/\b1\b/.test(q);

  return offres.sort((a, b) => {
    if (cherchePommesEnSac) {
      const aEstSac = /\b(sac|\d+lb|\d+kg|\d+g)\b/.test(normaliser(a.titre));
      const bEstSac = /\b(sac|\d+lb|\d+kg|\d+g)\b/.test(normaliser(b.titre));
      if (aEstSac !== bEstSac) return aEstSac ? -1 : 1;
    }
    return a.prix - b.prix;
  });
}

function chercherDansCatalogue(catalogue, requete) {
  const correspondances = [];
  for (const [cle, produit] of Object.entries(catalogue)) {
    if (!produit || !produit.offres) continue;
    const offresFiltrees = {};
    let aDesOffres = false;

    for (const [magasin, offre] of Object.entries(produit.offres)) {
      const nomReel = offre.nom || cle;
      if (!prixEstValide(offre.prix, nomReel)) continue;
      if (estCoherent(requete, nomReel)) {
        offresFiltrees[magasin] = offre;
        aDesOffres = true;
      }
    }
    if (aDesOffres) correspondances.push({ cle, offres: offresFiltrees });
  }
  return correspondances;
}

async function rechercherFlipp(cp, requete, exclureEnLigne) {
  const qNorm = normaliser(requete);
  let requeteApi = requete;
  if (qNorm === 'pain') requeteApi = 'pain tranche';
  else if (qNorm === 'pate' || qNorm === 'pates') requeteApi = 'pates alimentaires';
  else if (corrigerMot(qNorm) === 'celeri') requeteApi = 'celeri';

  const url = `https://backflipp.wishabi.com/flipp/items/search?locale=fr-ca&postal_code=${cp}&q=${encodeURIComponent(requeteApi)}`;
  const reponse = await fetch(url);
  const donnees = await reponse.json();

  const vus = new Set();
  return (donnees.items || [])
    .filter(item => {
      if (!item.current_price || !item.merchant_name) return false;
      if (exclureEnLigne && item.merchant_name.toLowerCase().includes('lufa')) return false;

      const titreFrancais = (item.name || '').split('|')[0].trim();
      if (!prixEstValide(item.current_price, titreFrancais)) return false;
      if (!estCoherent(requete, `${titreFrancais} ${item.brand || ''}`)) return false;

      const cleDoublon = `${item.merchant_name.toLowerCase()}|${titreFrancais.toLowerCase()}|${item.current_price}`;
      if (vus.has(cleDoublon)) return false;
      vus.add(cleDoublon);
      return true;
    })
    .map(item => ({
      ...item,
      name: (item.name || '').split('|')[0].trim()
    }))
    .sort((a, b) => parseFloat(a.current_price) - parseFloat(b.current_price));
}

async function analyserUnArticle(articleBrut, cp, exclureEnLigne, magasinsActifs) {
  const article = articleBrut.trim();
  if (!article) return null;

  const speciauxExact = await rechercherFlipp(cp, article, exclureEnLigne);
  const catalogueExact = chercherDansCatalogue(catalogueEnMemoire, article);

  const optionsParMagasin = {};
  const indexChoixMagasin = {};

  for (const magasin of magasinsActifs) {
    indexChoixMagasin[magasin] = 0;

    const speciauxMag = speciauxExact
      .filter(s => s.merchant_name.toLowerCase().includes(magasin.toLowerCase()))
      .map(s => ({
        prix: parseFloat(s.current_price),
        prixUnitaire: '',
        type: 'SPÉCIAL',
        titre: s.name,
        magasin: s.merchant_name,
        image: s.clean_image_url || s.clipping_image_url || '',
        valideJusqua: s.valid_to ? s.valid_to.split('T')[0] : ''
      }));

    const reguliersMag = catalogueExact
      .filter(p => p.offres && p.offres[magasin])
      .map(p => ({
        prix: p.offres[magasin].prix,
        prixUnitaire: p.offres[magasin].prixUnitaire || '',
        type: 'Régulier',
        titre: p.offres[magasin].nom,
        magasin: magasin,
        image: p.offres[magasin].image || '',
        valideJusqua: ''
      }));

    const offresMagasin = trierOffres([...speciauxMag, ...reguliersMag], article);
    optionsParMagasin[magasin] = offresMagasin.slice(0, 4);
  }

  const toutesLesOffres = trierOffres(Object.values(optionsParMagasin).flat(), article).slice(0, 6);

  return {
    article,
    optionsParMagasin,
    optionsGlobales: toutesLesOffres,
    indexChoixMagasin,
    indexChoixGlobal: 0
  };
}

app.post('/api/calculer', async (req, res) => {
  const { codePostal, articles, exclureEnLigne, inclureCostco, magasinsSelectionnes } = req.body;
  const cp = (codePostal || 'J8B1A1').replace(/\s+/g, '').toUpperCase();

  let magasinsActifs = Array.isArray(magasinsSelectionnes) && magasinsSelectionnes.length > 0
    ? magasinsPrincipaux.filter(m => magasinsSelectionnes.includes(m))
    : magasinsPrincipaux.filter(m => inclureCostco !== false || m !== 'Costco');

  try {
    const resultats = await Promise.all(
      (articles || []).map(articleBrut => analyserUnArticle(articleBrut, cp, exclureEnLigne, magasinsActifs))
    );
    const details = resultats.filter(Boolean);

    res.json({ codePostal: cp, magasinsPrincipaux: magasinsActifs, details });
  } catch (err) {
    res.status(500).json({ erreur: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ Serveur Match Price propre prêt sur le port ${PORT}`);
});