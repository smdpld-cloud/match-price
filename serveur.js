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
  'kirkland', 'signature', 'philadelphia', 'alexis'
]);

function imageEstValide(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) return false;
  if (/heart|favori|wishlist|placeholder|no-image|default|blank|icon|sprite|logo/i.test(url)) return false;
  return true;
}

function normaliser(texte) {
  return (texte || '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\bcraft\b/g, 'kraft')
    .replace(/\bdiner\b/g, 'dinner')
    .replace(/\bkd\b/g, 'kraft dinner')
    .replace(/\blean\b/g, 'maigre')
    .replace(/\b4\.54\s*kg\b/g, '10lb')
    .replace(/\b2\.27\s*kg\b/g, '5lb')
    .replace(/\b(\d+(?:\.\d+)?)\s*litres?\b/g, '$1l')
    .replace(/\b2000\s*ml\b/g, '2l')
    .replace(/\b4000\s*ml\b/g, '4l')
    .replace(/\b1000\s*ml\b/g, '1l')
    .replace(/\b1000\s*g\b/g, '1kg')
    .replace(/(\d)\.0+\s*(l|kg)\b/g, '$1$2')
    .replace(/(\d)\s+%/g, '$1%')
    .replace(/(\d)\s*(l|ml|g|kg|un|lb|pk)\b/g, '$1$2')
    .replace(/[^a-z0-9%.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function corrigerMot(mot) {
  return mot
    .replace(/^craft$/, 'kraft')
    .replace(/^diner$/, 'dinner')
    .replace(/^yaourt/, 'yogourt')
    .replace(/^celerie$/, 'celeri')
    .replace(/^seleri$/, 'celeri')
    .replace(/^brocolli$/, 'brocoli')
    .replace(/^spagetti$/, 'spaghetti')
    .replace(/s$/, '');
}

function analyserIntentionLigne(ligneBrute) {
  let texte = (ligneBrute || '').trim();
  let quantite = 1;
  let poidsCharcuterieGrammes = null;

  const matchQte = texte.match(/^(\d+)\s*(?:x\b|boites?\b|paquets?\b|sacs?\b|canettes?\b|bouteilles?\b)?\s+(.+)$/i);
  if (matchQte) {
    const q = parseInt(matchQte[1], 10);
    if (q >= 2 && q <= 20) {
      quantite = q;
      texte = matchQte[2].trim();
    }
  }

  const normTemp = normaliser(texte);
  if (/\b(1\s*demi\s*livre|demi\s*livre|1\s*2\s*lb|0\.5\s*lb|225g|227g|250g)\b/.test(normTemp)) {
    poidsCharcuterieGrammes = 227;
    texte = texte
      .replace(/\b(1\s*demi[- ]livre|demi[- ]livre|1\/2\s*lb|0[.,]5\s*lb|225\s*g|227\s*g|250\s*g)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (/\b(1\s*livre|1lb|454g)\b/.test(normTemp) && /\b(jambon|dinde|salami|bologne|roti|viande\s*fumee)\b/.test(normTemp)) {
    poidsCharcuterieGrammes = 454;
    texte = texte
      .replace(/\b(1\s*livre|1\s*lb|454\s*g)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return {
    requeteRecherche: texte || ligneBrute.trim(),
    quantite,
    poidsCharcuterieGrammes
  };
}

function creerRequeteElargie(requete, niveau) {
  const mots = normaliser(requete).split(' ').filter(Boolean);
  const sansFormats = mots.filter(m => !/^\d/.test(m));
  if (niveau === 1) {
    return sansFormats.join(' ').trim();
  }
  const sansMarques = sansFormats.filter(m => !marquesConnues.has(m));
  return sansMarques.join(' ').trim();
}

function calculerPrixPoidsCharcuterie(offre, poidsGrammes) {
  const unit = (offre.prixUnitaire || '').toLowerCase().replace(',', '.');
  const m100g = unit.match(/(\d+(?:\.\d+)?)\s*\$\s*\/\s*100\s*g/);
  if (m100g) return parseFloat(((parseFloat(m100g[1]) * poidsGrammes) / 100).toFixed(2));
  const mLb = unit.match(/(\d+(?:\.\d+)?)\s*\$\s*\/\s*1?\s*lb/);
  if (mLb) return parseFloat(((parseFloat(mLb[1]) * (poidsGrammes / 453.6))).toFixed(2));
  const mKg = unit.match(/(\d+(?:\.\d+)?)\s*\$\s*\/\s*1?\s*kg/);
  if (mKg) return parseFloat(((parseFloat(mKg[1]) * (poidsGrammes / 1000))).toFixed(2));
  return null;
}

function contientTousLesMotsStrict(requete, texteProduit) {
  const motsReq = normaliser(requete).split(' ').filter(Boolean);
  const motsTitre = normaliser(texteProduit).split(' ').filter(Boolean);
  if (motsReq.length === 0) return false;

  const estRequeteOeufs = motsReq.some(m => m === 'oeuf' || m === 'oeufs');

  return motsReq.every(mr => {
    if (mr === 'oeuf' || mr === 'oeufs') {
      return motsTitre.some(mt => mt === 'oeuf' || mt === 'oeufs');
    }
    if (/^\d+$/.test(mr)) {
      const matchNombre = motsTitre.some(mt => mt === mr || new RegExp(`^${mr}[a-z]+$`).test(mt));
      if (matchNombre) return true;
      if (mr === '12' && estRequeteOeufs) {
        return motsTitre.some(mt => mt === 'douzaine' || mt === '1douz');
      }
      return false;
    }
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
    'sans produits laitiers', 'violife', 'daiya',
    'antisudorifique', 'deodorant', 'shampooing', 'savon',
    'chocolat', 'chocolats', 'cacao', 'bonbon', 'bonbons', 'kinder', 'cadbury', 'surprise', 'milk2go',
    'guimauve', 'marshmallow',
    'yogourt', 'yogourts', 'yaourt', 'fromage', 'creme glacee', 'sorbet', 'pouding',
    'cereal', 'cereale', 'cereales', 'gruau', 'barre', 'barres',
    'saucisse', 'saucisses', 'feuillete', 'feuilletes', 'tourtiere', 'lasagne', 'pizza',
    'quiche', 'croquette', 'croquettes', 'pepite', 'pepites', 'soupe', 'potage',
    'salade', 'sandwich', 'sandwichs', 'wrap', 'burger', 'croustille', 'croustilles', 'chips',
    'craquelin', 'craquelins', 'biscuit', 'biscuits', 'gateau', 'tarte', 'muffin',
    'collation', 'collations', 'compote', 'puree', 'confiture', 'tartinade', 'sirop',
    'jus', 'boisson', 'nectar', 'smoothie', 'milkshake', 'cafe', 'the',
    'sauce', 'trempette', 'vinaigrette', 'bouillon', 'assaisonnement', 'epice', 'epices',
    'margarine', 'becel', 'nouille', 'nouilles', 'pates', 'accompagnement', 'knorr',
    'riz', 'minute rice', 'focaccia', 'taco', 'tacos', 'old el paso', 'tourbillons', 'fournee doree',
    'bols gouters', 'bol gouter', '58g', 'gazeuse', 'plantain', 'sechees'
  ];
  for (const mot of interditsGlobaux) {
    if (mot === 'boisson' && racine === 'lait' && /\blait\b/.test(t)) continue;
    if (mot === 'fromage' && (racine === 'kraft' || racine === 'dinner')) continue;
    if ((mot === 'pates' || mot === 'nouille' || mot === 'nouilles') && (racine === 'pate' || racine === 'spaghetti' || racine === 'macaroni')) continue;
    if (mot === 'riz' && racine === 'riz') continue;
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
    const qualValides = [
      'vache', 'ferme', 'poule', 'poules', 'table', 'boulangerie', 'menage',
      'fume', 'tranche', 'erable', 'semoule', 'porc', 'mer', 'terre', 'serre',
      'champs', 'cuisson', 'culture', 'baratte', 'laiterie', 'premiere'
    ];
    if (!qualValides.includes(qual) && !q.includes(qual)) {
      return false;
    }
  }

  const matchContenant = t.match(new RegExp(`\\b([a-z0-9%]+)\\s+(de|d)\\s+${racine}`));
  if (matchContenant && !t.startsWith(racine)) {
    const avant = matchContenant[1];
    const contenantsValides = ['coeur', 'coeurs', 'branche', 'branches', 'botte', 'poitrine', 'poitrines', 'cuisse', 'cuisses', 'filet', 'filets', 'sac', 'sacs', 'boite', 'bouteille', 'paquet', 'tranche', 'tranches', 'douzaine', 'brique', 'pot', 'pinte', 'carton', 'grappe', 'livre', 'demi'];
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

    const volReq = motsReq.find(m => /^\d+(?:l|ml)$/.test(m));
    if (volReq) {
      const volsTitre = t.match(/\b\d+(?:\.\d+)?(?:l|ml)\b/g) || [];
      if (volsTitre.length > 0 && !volsTitre.includes(volReq)) return false;
    }
  }

  if (racine === 'creme') {
    const fauxCremes = [
      'mais', 'glacage', 'cremeux', 'cremeuse', 'soya', 'avoine', 'amande', 'coco',
      'vegetale', 'champignon', 'champignons', 'asperge', 'asperges', 'tomate',
      'brocoli', 'poireau', 'legumes', 'volaille', 'poulet', 'boeuf', 'palourde',
      'raser', 'mains', 'corps', 'visage', 'solaire', 'hydratante',
      'liqueur', 'baileys', 'caramel', 'tartiner', 'noisette', 'pistache', 'vanille',
      'fouettee', 'cool whip', 'sure', 'sur', 'aigre', 'sucree', 'epaisse', 'kremdensada', 'angel',
      'ble', 'devon', 'coombe'
    ];
    if (!fauxCremes.some(f => q.includes(f)) && fauxCremes.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;

    const pctReq = motsReq.find(m => /^\d+(?:\.\d+)?%$/.test(m));
    if (pctReq) {
      const pctsTitre = t.match(/\b\d+(?:\.\d+)?%/g) || [];
      if (pctsTitre.length > 0 && !pctsTitre.includes(pctReq)) return false;
    }
  }

  if (racine === 'beurre') {
    const fauxBeurres = [
      'clarifie', 'ghee', 'arachide', 'amande', 'noisette', 'cacao', 'karite',
      'pur beurre', 'croissant', 'croissants', 'brioche', 'miche', 'plat', 'fines herbes',
      'gochujang', 'mais', 'popcorn', 'ail', 'caramel', 'sucre', 'erable', 'riz'
    ];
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
    const painsSpeciaux = [
      'hamburger', 'hamburgers', 'hot dog', 'kaiser', 'pita', 'naan', 'bagel',
      'baguette', 'brioche', 'croissant', 'muffin', 'tortilla', 'grille',
      'banane', 'raisin', 'pain plat', 'roti', 'ciabatta', 'focaccia',
      'partager', 'ail', 'parmesan', 'crouton', 'chapelure', 'levain'
    ];
    if (!painsSpeciaux.some(f => q.includes(f)) && painsSpeciaux.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;
  }

  if (racine === 'bacon') {
    const fauxBacons = [
      'sandwich', 'sandwichs', 'dejeuner', 'matin', 'bagel', 'croissant',
      'muffin', 'omelette', 'oeuf', 'oeufs', 'burrito', 'panini', 'poutine',
      'feves', 'haricots', 'patate', 'pommes de terre', 'rissolees', 'bouchees',
      'trempette', 'mayonnaise', 'vinaigrette', 'assaisonnement', 'miettes', 'focaccia'
    ];
    if (!fauxBacons.some(f => q.includes(f)) && fauxBacons.some(f => new RegExp(`\\b${f}\\b`).test(t))) return false;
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
  const chercheBeurre = /\bbeurre\b/.test(q);
  const cherchePain = /\bpain\b/.test(q);
  const chercheYogourt = /\byogourt\b/.test(q) && !/\bboire\b/.test(q);
  const chercheKD = /\bkraft\b/.test(q) || /\bdinner\b/.test(q);
  const pctRecherche = q.match(/\b\d+(?:\.\d+)?%/)?.[0];

  return offres.sort((a, b) => {
    const na = normaliser(a.titre);
    const nb = normaliser(b.titre);

    if (pctRecherche) {
      const aBonPct = na.includes(pctRecherche);
      const bBonPct = nb.includes(pctRecherche);
      if (aBonPct !== bBonPct) return aBonPct ? -1 : 1;
    }

    if (chercheKD) {
      const aClassique = /\b(200g|225g|175g|original|originale)\b/.test(na) && !/\b(deluxe|cuit au four|12x|12 x)\b/.test(na);
      const bClassique = /\b(200g|225g|175g|original|originale)\b/.test(nb) && !/\b(deluxe|cuit au four|12x|12 x)\b/.test(nb);
      if (aClassique !== bClassique) return aClassique ? -1 : 1;
    }

    if (chercheBeurre) {
      const a454 = /\b(454g|450g|sale|non sale)\b/.test(na);
      const b454 = /\b(454g|450g|sale|non sale)\b/.test(nb);
      if (a454 !== b454) return a454 ? -1 : 1;
    }

    if (cherchePain) {
      const aTranche = /\b(tranche|675g|600g|570g|blanc|ble)\b/.test(na);
      const bTranche = /\b(tranche|675g|600g|570g|blanc|ble)\b/.test(nb);
      if (aTranche !== bTranche) return aTranche ? -1 : 1;
    }

    if (chercheYogourt) {
      const aBoire = /\bboire\b/.test(na);
      const bBoire = /\bboire\b/.test(nb);
      if (aBoire !== bBoire) return aBoire ? 1 : -1;
    }

    if (cherchePommesEnSac) {
      const aEstSac = /\b(sac|\d+lb|\d+kg|\d+g)\b/.test(na);
      const bEstSac = /\b(sac|\d+lb|\d+kg|\d+g)\b/.test(nb);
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
      const texteComplet = `${nomReel} ${offre.prixUnitaire || ''}`;
      if (estCoherent(requete, texteComplet)) {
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
  else if (qNorm.includes('kraft dinner')) requeteApi = 'kraft dinner';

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

function construireOffresMagasin(magasin, speciauxListe, catalogueListe, quantite, poidsCharcuterieGrammes, estRepli) {
  const speciauxMag = speciauxListe
    .filter(s => s.merchant_name.toLowerCase().includes(magasin.toLowerCase()))
    .map(s => {
      let prixUnitaireNum = parseFloat(s.current_price);
      let labelTitre = s.name.replace(/D[ÎI]NER KRAFT KD SUR LE POUCE/i, 'Dîner Kraft (Boîte 200 g / Sur le pouce)');
      let labelUnit = '';

      if (poidsCharcuterieGrammes && prixUnitaireNum < 4.25 && !/\b\d+\s*(g|kg|lb)\b/i.test(s.name)) {
        const prixPourPoids = parseFloat(((prixUnitaireNum * poidsCharcuterieGrammes) / 100).toFixed(2));
        labelUnit = `${prixUnitaireNum.toFixed(2)} $/100g (~${poidsCharcuterieGrammes} g / ${poidsCharcuterieGrammes === 227 ? '½ lb' : '1 lb'})`;
        prixUnitaireNum = prixPourPoids;
      }

      const prixFinal = parseFloat((prixUnitaireNum * quantite).toFixed(2));
      const baseTitre = quantite > 1 ? `${quantite}× ${labelTitre}` : labelTitre;
      if (quantite > 1) {
        labelUnit = `${quantite} × ${prixUnitaireNum.toFixed(2)} $` + (labelUnit ? ` (${labelUnit})` : '');
      }
      const imgRaw = s.clean_image_url || s.clipping_image_url || '';
      return {
        prix: prixFinal,
        prixUnitaire: labelUnit,
        type: 'SPÉCIAL',
        titre: estRepli ? `${baseTitre} (Alternatif)` : baseTitre,
        magasin: s.merchant_name,
        image: imageEstValide(imgRaw) ? imgRaw : '',
        valideJusqua: s.valid_to ? s.valid_to.split('T')[0] : '',
        estAlternatif: estRepli
      };
    });

  const reguliersMag = catalogueListe
    .filter(p => p.offres && p.offres[magasin])
    .map(p => {
      const offre = p.offres[magasin];
      let prixCalcule = offre.prix;
      let labelTitre = offre.nom;
      let labelUnit = offre.prixUnitaire || '';

      const estPreemballe = /\b\d+\s*(g|kg)\b/i.test(offre.nom) && !/\/\s*1?\s*kg\b/i.test(offre.nom);
      if (poidsCharcuterieGrammes && !estPreemballe) {
        const prixAuPoids = calculerPrixPoidsCharcuterie(offre, poidsCharcuterieGrammes);
        if (prixAuPoids && prixAuPoids > 0.50) {
          prixCalcule = prixAuPoids;
          labelTitre = `${offre.nom} (~${poidsCharcuterieGrammes} g / ${poidsCharcuterieGrammes === 227 ? '½ lb' : '1 lb'})`;
        }
      }

      const prixFinal = parseFloat((prixCalcule * quantite).toFixed(2));
      if (quantite > 1) {
        labelTitre = `${quantite}× ${labelTitre}`;
        labelUnit = `${quantite} × ${prixCalcule.toFixed(2)} $` + (labelUnit ? ` (${labelUnit})` : '');
      }
      if (estRepli) {
        labelTitre = `${labelTitre} (Alternatif)`;
      }

      return {
        prix: prixFinal,
        prixUnitaire: labelUnit,
        type: 'Régulier',
        titre: labelTitre,
        magasin: magasin,
        image: imageEstValide(offre.image) ? offre.image : '',
        valideJusqua: '',
        estAlternatif: estRepli
      };
    });

  return [...speciauxMag, ...reguliersMag];
}

function completerImagesManquantes(optionsParMagasin) {
  const toutes = Object.values(optionsParMagasin).flat();
  const imagesParSignature = new Map();

  const signatureProduit = (titre) => {
    const norm = normaliser(titre.replace(/\(Alternatif\)/gi, ''));
    const motsSignificatifs = norm.split(' ').filter(m =>
      m.length >= 4 && !['sans', 'avec', 'pour', 'prepare', 'canada', 'quebec', 'sponsorise', 'nouveau'].includes(m)
    );
    const pct = norm.match(/\b\d+(?:\.\d+)?%/)?.[0] || '';
    return motsSignificatifs.slice(0, 3).join('|') + '|' + pct;
  };

  for (const opt of toutes) {
    if (!imageEstValide(opt.image)) continue;
    const sig = signatureProduit(opt.titre);
    if (sig.length > 3 && !imagesParSignature.has(sig)) {
      imagesParSignature.set(sig, opt.image);
    }
  }

  for (const opt of toutes) {
    if (imageEstValide(opt.image)) continue;
    const sig = signatureProduit(opt.titre);
    if (imagesParSignature.has(sig)) {
      opt.image = imagesParSignature.get(sig);
    }
  }
}

async function analyserUnArticle(articleBrut, cp, exclureEnLigne, magasinsActifs) {
  const article = articleBrut.trim();
  if (!article) return null;

  const { requeteRecherche, quantite, poidsCharcuterieGrammes } = analyserIntentionLigne(article);

  const speciauxExact = await rechercherFlipp(cp, requeteRecherche, exclureEnLigne);
  let catalogueExact = chercherDansCatalogue(catalogueEnMemoire, requeteRecherche);

  if (/lait\s+2%\s+2l/i.test(normaliser(requeteRecherche))) {
    const aProvigo = catalogueExact.some(p => p.offres && p.offres['Provigo']);
    if (!aProvigo) {
      const secoursLait = chercherDansCatalogue(catalogueEnMemoire, 'lait 2%')
        .filter(p => p.offres && p.offres['Provigo'] && p.offres['Provigo'].prix >= 4.20 && p.offres['Provigo'].prix <= 6.50);
      catalogueExact = [...catalogueExact, ...secoursLait];
    }
  }

  const reqNiveau1 = creerRequeteElargie(requeteRecherche, 1);
  const reqNiveau2 = creerRequeteElargie(requeteRecherche, 2);

  let catalogueNiv1 = null;
  let speciauxNiv1 = null;
  let catalogueNiv2 = null;
  let speciauxNiv2 = null;

  const optionsParMagasin = {};
  const alternativesParMagasin = {};
  const indexChoixMagasin = {};

  for (const magasin of magasinsActifs) {
    indexChoixMagasin[magasin] = 0;

    const offresExactes = trierOffres(
      construireOffresMagasin(magasin, speciauxExact, catalogueExact, quantite, poidsCharcuterieGrammes, false),
      requeteRecherche
    ).slice(0, 4);

    let alternatives = [];
    if (offresExactes.length === 0) {
      if (reqNiveau1 && reqNiveau1 !== normaliser(requeteRecherche)) {
        if (catalogueNiv1 === null) {
          catalogueNiv1 = chercherDansCatalogue(catalogueEnMemoire, reqNiveau1);
          speciauxNiv1 = await rechercherFlipp(cp, reqNiveau1, exclureEnLigne);
        }
        alternatives = construireOffresMagasin(
          magasin, speciauxNiv1, catalogueNiv1, quantite, poidsCharcuterieGrammes, true
        );
      }
      if (alternatives.length === 0 && reqNiveau2 && reqNiveau2 !== reqNiveau1 && reqNiveau2.length >= 3) {
        if (catalogueNiv2 === null) {
          catalogueNiv2 = chercherDansCatalogue(catalogueEnMemoire, reqNiveau2);
          speciauxNiv2 = await rechercherFlipp(cp, reqNiveau2, exclureEnLigne);
        }
        alternatives = construireOffresMagasin(
          magasin, speciauxNiv2, catalogueNiv2, quantite, poidsCharcuterieGrammes, true
        );
      }
    }

    optionsParMagasin[magasin] = offresExactes;
    alternativesParMagasin[magasin] = trierOffres(alternatives, requeteRecherche).slice(0, 4);
  }

  completerImagesManquantes(optionsParMagasin);
  completerImagesManquantes(alternativesParMagasin);

  const toutesLesOffres = trierOffres(Object.values(optionsParMagasin).flat(), requeteRecherche).slice(0, 6);

  return {
    article,
    optionsParMagasin,
    alternativesParMagasin,
    optionsGlobales: toutesLesOffres,
    indexChoixMagasin,
    indexChoixGlobal: 0
  };
}

app.get('/api/suggestions', (req, res) => {
  const brut = (req.query.q || '').trim();
  const { requeteRecherche } = analyserIntentionLigne(brut);
  const qNorm = normaliser(requeteRecherche);
  if (qNorm.length < 2) return res.json([]);

  const motsBase = new Set(qNorm.split(' '));
  const compteurs = new Map();

  const ajouterSuggestion = (textePropre, magasinsSet, prix) => {
    const cle = normaliser(textePropre);
    if (!cle || cle === qNorm) return;
    if (!compteurs.has(cle)) {
      compteurs.set(cle, { texte: textePropre, magasins: new Set(), prixMin: Infinity });
    }
    const item = compteurs.get(cle);
    magasinsSet.forEach(m => item.magasins.add(m));
    if (prix && prix < item.prixMin) item.prixMin = prix;
  };

  for (const [cle, produit] of Object.entries(catalogueEnMemoire)) {
    if (!produit || !produit.offres) continue;
    const magasins = Object.keys(produit.offres);
    if (magasins.length === 0) continue;

    const premierNom = produit.offres[magasins[0]].nom || cle;
    if (!estCoherent(requeteRecherche, premierNom)) continue;

    const normNom = normaliser(premierNom);
    const motsNom = normNom.split(' ');
    const setMag = new Set(magasins);
    const prixMinOffre = Math.min(...magasins.map(m => produit.offres[m].prix || Infinity));

    for (const mot of motsNom) {
      if (motsBase.has(mot) || mot.length < 2) continue;
      if (/^\d+(?:\.\d+)?%$/.test(mot) || /^\d+(?:l|g|kg|un)$/.test(mot) || marquesConnues.has(mot) ||
          ['sale', 'non', 'sans', 'lactose', 'blanc', 'ble', 'entier', 'tranche', 'erable', 'fume', 'maigre', 'mi', 'grec'].includes(mot)) {
        const suffixe = mot === 'non' && normNom.includes('non sale') ? 'non salé'
          : mot === 'sans' && normNom.includes('sans lactose') ? 'sans lactose'
          : mot === 'sans' && normNom.includes('sans sel') ? 'sans sel'
          : mot === 'ble' ? 'blé entier'
          : mot === 'sale' ? 'salé'
          : mot === 'erable' ? 'érable'
          : mot;
        ajouterSuggestion(`${requeteRecherche} ${suffixe}`, setMag, prixMinOffre);
      }
    }
  }

  const top = Array.from(compteurs.values())
    .sort((a, b) => {
      if (b.magasins.size !== a.magasins.size) return b.magasins.size - a.magasins.size;
      return a.prixMin - b.prixMin;
    })
    .slice(0, 6)
    .map(g => ({
      texte: g.texte,
      nbMagasins: g.magasins.size,
      prixDes: isFinite(g.prixMin) ? g.prixMin.toFixed(2) : null
    }));

  res.json(top);
});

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