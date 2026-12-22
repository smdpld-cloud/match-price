const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

const MAGASINS_PRINCIPAUX = ['IGA', 'Metro', 'Maxi', 'Super C', 'Provigo'];

// ==========================================
// 1. SYNONYMES QUÉBÉCOIS & NETTOYAGE UNIVERSEL DES BANNIÈRES
// ==========================================
const SYNONYMES_PHRASES = [
  [/\bpates?\s+a\s+dents?\b/g, 'dentifrice'],
  [/\b(?:ceasar|caesar)\b/g, 'cesar'],
  [/\bbeurre\s+de\s+peanuts?\b/g, 'beurre arachide'],
  [/\bpapier\s+(?:de\s+toilette|cul|de\s+bain|salle\s+de\s+bain)\b/g, 'papier hygienique'],
  [/\bpatates?\b/g, 'pommes de terre'],
  [/\bessuie[- ]?tout\b/g, 'essuie tout'],
  [/\bshampooing\b/g, 'shampoing'],
  [/\b2\s*plis\b/g, '2 epaisseurs'],
  [/\bdeux\s*epaisseurs\b/g, '2 epaisseurs'],
  [/\bœ/g, 'oe']
];

const GROUPES_SYNONYMES = [
  ['deodorant', 'antisudorifique'],
  ['spray', 'vaporisateur', 'aerosol'],
  ['liqueur', 'boisson'],
  ['saucisse', 'saucisses'],
  ['shampoing', 'shampooing']
];

const MOTS_EMBALLAGE = new Set([
  'paquet', 'paquets', 'caisse', 'caisses', 'bouteille', 'bouteilles',
  'boite', 'boites', 'sac', 'sacs', 'pot', 'pots', 'bocal', 'bocaux',
  'tube', 'tubes', 'canne', 'cannes', 'conserve', 'conserves', 'lot', 'paq'
]);

const STOP_WORDS = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'au', 'aux', 'et', 'en', 'd', 'l', 'a', 'un', 'une', 'pour', 'par'
]);

const MARQUES_NATIONALE_OU_COMMUNE = [
  'beatrice', 'quebon', 'natrel', 'lactantia', 'olymel', 'maple lodge', 'maple leaf', 'st hubert',
  'la cage', 'gusta', 'primo', 'catelli', 'barilla', 'italpasta', 'kraft', 'heinz',
  'hunts', 'classico', 'gallo', 'bertolli', 'knorr', 'clark', 'oreo', 'christie',
  'dare', 'liberte', 'yoplait', 'danone', 'astro', 'tassimo', 'folgers', 'maxwell house',
  'lavazza', 'tim hortons', 'keurig', 'nescafe', 'charmin', 'cashmere', 'royale',
  'cottonelle', 'scotties', 'bounty', 'villaggio', 'st methode', 'pom', 'fairlife',
  'nutrilait', 'becel', 'lancia', 'burnbrae', 'naturoeuf', 'lovo', 'dubreton', 'lafleur',
  'bon matin', 'gadoua', 'schneiders', 'roma', 'ruffles', 'lays', 'doritos', 'ritz',
  'kelloggs', 'post', 'quaker', 'general mills', 'saputo', 'tre stelle', 'black diamond',
  'p\'tit quebec', 'ptit quebec', 'philadelphia', 'hellmanns', 'frenchs', 'campbells'
];

const MARQUES_MAISON_EXCLUSIVES = [
  'selection', 'irresistibles', 'irresistible', 'compliments', 'panache', 'sans nom',
  'le choix du president', 'pc', 'menu bleu', 'great value', 'mon marche fraicheur', 'kirkland'
];

const TYPES_ALIMENTS_CLES = [
  'oeuf', 'lait', 'beurre', 'bacon', 'pain', 'poulet', 'boeuf', 'porc', 'saumon', 'thon',
  'fromage', 'yogourt', 'creme', 'biscuit', 'croustille', 'pate', 'spaghetti', 'penne',
  'macaroni', 'riz', 'sauce', 'soupe', 'jus', 'cafe', 'the', 'eau', 'huile', 'farine',
  'sucre', 'miel', 'sirop', 'banane', 'pomme', 'orange', 'fraise', 'bleuet', 'raisin',
  'laitue', 'tomate', 'concombre', 'carotte', 'oignon', 'poivron', 'patate', 'brocoli',
  'papier hygienique', 'essuie tout', 'dentifrice', 'savon'
];

// Coupes et sous-types critiques : empêchent "poitrine de poulet" de fusionner avec "coeurs de poulet"
const COUPES_ET_SOUS_TYPES = [
  'haut de cuisse', 'hauts de cuisse', 'poitrine', 'cuisse', 'pilon', 'aile', 'coeur', 'foie',
  'gesier', 'filet', 'escalope', 'laniere', 'pepite', 'croquette', 'boulette', 'brochette',
  'roti', 'hache', 'extra maigre', 'mi maigre', 'maigre', 'longe', 'cotelette', 'cote',
  'epais', 'epaisses', 'erable', 'fume', 'poivre', 'sans sucre', 'reduit en sel', 'sans sel',
  'sans lactose', 'proteine', 'bagel', 'pita', 'tortilla', 'naan', 'ciabatta', 'baguette',
  'miche', 'croissant', 'brioche', 'hamburger', 'hot dog', 'entier', 'demi'
];

const COUPES_ABATS_EXCLUS_PAR_DEFAUT = /\b(?:coeurs?|foies?|gesiers?|abats?|pattes?)\b/;

const ADJECTIFS_NON_PRINCIPAUX = new Set([
  'gros', 'grosse', 'grosses', 'petit', 'petite', 'petits', 'moyen', 'moyenne',
  'blanc', 'blanche', 'blancs', 'brun', 'brune', 'bruns', 'rouge', 'vert', 'jaune',
  'tranche', 'tranches', 'entier', 'entiere', 'finement', 'filtre', 'lactose',
  'sale', 'doux', 'fort', 'mi', 'bio', 'biologique', 'nature', 'frais', 'fraiche',
  'categorie', 'qualite', 'bon', 'matin', 'menu', 'bleu', 'choix', 'president', 'sans', 'nom',
  'desosse', 'desossee', 'peau'
]);

function decollerTitresBanniere(titre) {
  let t = String(titre || '');
  // Enlever les préfixes collés de Maxi / Provigo / IGA
  t = t
    .replace(/^sale\s*:\s*,?\s*formerly\s*:\s*/i, '')
    .replace(/^nouveau(?=[A-ZÀ-Ÿa-zà-ÿ])/gi, '')
    .replace(/pr[ée]par[ée]\s+au\s+qu[ée]bec/gi, ' ')
    .replace(/pr[ée]par[ée]\s+au\s+canada/gi, ' ')
    .replace(/([a-zà-ÿ])(\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|un|ea|ch)\b)/gi, '$1 $2')
    .replace(/(\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|un|ea|ch))([a-zà-ÿ])/gi, '$1 $2')
    .replace(/(\d+%)(?=[a-zà-ÿ])/gi, '$1 ');

  // Décoller les marques connues collées à un mot (ex: "natrellait" -> "natrel lait")
  const marquesCollees = ['natrel', 'lactantia', 'beatrice', 'quebon', 'olymel', 'lafleur', 'dubreton', 'burnbrae', 'compliments', 'selection', 'irresistibles', 'kraft', 'heinz', 'catelli', 'barilla'];
  for (const m of marquesCollees) {
    t = t.replace(new RegExp(`([a-zà-ÿ])(${m})`, 'gi'), '$1 $2');
    t = t.replace(new RegExp(`(${m})([a-zà-ÿ]{3,})`, 'gi'), '$1 $2');
  }

  return t;
}

function nettoyerTitreBrutBanniere(titre) {
  return decollerTitresBanniere(titre)
    .replace(/\b(?:Vendue? individuellement|calibre gros|pondus en liberté)\b/gi, ' ')
    .replace(/,?\s*\d+(?:[.,]\d+)?\s*(?:l|ml|g|kg|ea|un|ch)\s*,\s*\d+[.,]\d{2}\s*\$\s*\/\s*[a-z0-9]+/gi, ' ')
    .replace(/,?\s*\d+[.,]\d{2}\s*\$\s*(?:\/|par|per)\s*[a-z0-9]+/gi, ' ')
    .replace(/\b\d+\s+[.,]?\d{2}\s*(?:\/?\s*100\s*(?:ml|g)|10)\s*$/gi, ' ')
    .replace(/,?\s*cons\.?\s*\d+[.,]\d{2}\s*\$.*$/i, '')
    .replace(/\b([A-Za-zÀ-ÿ0-9']{3,})\s+\1\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
    .trim();
}

function normaliserTexte(str) {
  let texte = nettoyerTitreBrutBanniere(str)
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\-]/g, ' ')
    .replace(/\b(?:lot|paq|paquet)\s+de\s+(\d+)\b/g, '$1un')
    .replace(/\b(\d+)\s*(?:ea|ch|un|unite|unites)\b/g, '$1un')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:litres?|l)\b/g, '$1l')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:millilitres?|ml)\b/g, '$1ml')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:kilogrammes?|kg)\b/g, '$1kg')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:grammes?|g)\b/g, '$1g')
    .replace(/(\d+)\s*x\s*(\d+)/gi, '$1x $2')
    .replace(/(\d+)\s*%/g, '$1%')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [regex, remplacement] of SYNONYMES_PHRASES) {
    texte = texte.replace(regex, remplacement);
  }
  return texte.replace(/\s+/g, ' ').trim();
}

// Corrige les prix multi-achats (ex: prix = 9.50 avec prixUnitaire = "ou 5,49 $ ch. 2,38 $ /100g")
function extrairePrixUnitaireReel(prixBrut, prixUnitaireBrut) {
  let prix = parseFloat(String(prixBrut).replace(',', '.').replace(/[^0-9.]/g, ''));
  if (isNaN(prix) || prix <= 0) return { prix: NaN, estMultiAchat: false };

  const pu = String(prixUnitaireBrut || '').replace(/\u00a0/g, ' ');
  const mChacun = pu.match(/\bou\s+(\d+(?:[.,]\d{1,2}))\s*\$?\s*(?:ch\.?|chaque|ea|un\.?)\b/i);
  if (mChacun) {
    const prixCh = parseFloat(mChacun[1].replace(',', '.'));
    if (!isNaN(prixCh) && prixCh > 0 && prixCh < prix) {
      return { prix: prixCh, estMultiAchat: true, prixMulti: prix };
    }
  }

  return { prix, estMultiAchat: false };
}

function detecterMarqueDansTitre(titreNorm) {
  const t = ` ${titreNorm} `;
  return MARQUES_NATIONALE_OU_COMMUNE.find(m => t.includes(` ${m} `)) || '';
}

function detecterCoupesDansTitre(titreNorm) {
  const t = ` ${titreNorm} `;
  const trouvees = [];
  for (const coupe of COUPES_ET_SOUS_TYPES) {
    if (new RegExp(`(^|\\s)${coupe}s?(\\s|$)`).test(t)) {
      const sing = coupe.endsWith('s') && coupe.length > 4 && !coupe.includes(' ') ? coupe.slice(0, -1) : coupe;
      if (!trouvees.includes(sing)) trouvees.push(sing);
    }
  }
  return trouvees;
}

function signatureProduit(str) {
  const mots = normaliserTexte(str)
    .split(' ')
    .filter(m => m.length >= 2 || /^\d/.test(m))
    .filter(m => !STOP_WORDS.has(m))
    .filter(m => !MARQUES_MAISON_EXCLUSIVES.includes(m))
    .map(m => (m.endsWith('s') && m.length > 3 && !/^\d/.test(m) ? m.slice(0, -1) : m));

  return Array.from(new Set(mots)).sort().join('|');
}

function cleRegroupementProduit(titreNorm) {
  const marqueNationale = detecterMarqueDansTitre(titreNorm);
  const typeBase = TYPES_ALIMENTS_CLES.find(
    t => new RegExp(`(^|\\s)${t}s?(\\s|$)`).test(titreNorm)
  ) || '';

  if (!typeBase) return '';

  const coupes = detecterCoupesDansTitre(titreNorm).sort().join('+');
  const pct = (titreNorm.match(/\b\d+(?:[.,]\d+)?%\b/) || [])[0] || '';
  const fmt = (titreNorm.match(/\b\d+(?:[.,]\d+)?(?:ml|l|g|kg|un)\b/) || [])[0] || '';
  const estBio = /\b(?:bio|biologique)\b/.test(titreNorm) ? 'bio' : '';

  return [typeBase, coupes, estBio, marqueNationale, pct, fmt].filter(Boolean).join('|');
}

function nettoyerTitreSuggestion(titre) {
  return nettoyerTitreBrutBanniere(titre);
}

function obtenirVariantesMot(mot) {
  const sing = mot.endsWith('s') && mot.length > 3 ? mot.slice(0, -1) : mot;
  for (const groupe of GROUPES_SYNONYMES) {
    if (groupe.includes(mot) || groupe.includes(sing)) {
      return groupe;
    }
  }
  return [mot];
}

// ==========================================
// 2. CHARGEMENT DU CATALOGUE + BASE MAÎTRE
// ==========================================
let catalogueLocal = [];
let catalogueBrut = {};
let baseMaitreListe = [];
let baseMaitreParId = new Map();

function normaliserMagasin(nomBrut) {
  const n = normaliserTexte(nomBrut);
  if (n.includes('iga')) return 'IGA';
  if (n.includes('metro')) return 'Metro';
  if (n.includes('maxi')) return 'Maxi';
  if (n.includes('super c')) return 'Super C';
  if (n.includes('provigo')) return 'Provigo';
  if (n.includes('walmart')) return 'Walmart';
  if (n.includes('costco')) return 'Costco';
  return nomBrut || 'Autre';
}

function extraireProduitsDepuisObjet(data, magDefaut, resultat = []) {
  if (!data) return resultat;
  if (Array.isArray(data)) {
    data.forEach(el => extraireProduitsDepuisObjet(el, magDefaut, resultat));
    return resultat;
  }
  if (typeof data === 'object') {
    const titre = data.titre || data.nom || data.name || data.title || data.produit || data.product_name;
    const prixBrut = data.prix ?? data.price ?? data.current_price ?? data.prix_regulier;
    if (titre && prixBrut !== undefined) {
      const prixUnitaire = String(data.prixUnitaire || data.prix_unitaire || data.unit_price || '');
      const { prix, estMultiAchat } = extrairePrixUnitaireReel(prixBrut, prixUnitaire);
      if (!isNaN(prix) && prix > 0) {
        const magasin = normaliserMagasin(data.magasin || data.banniere || data.merchant || data.store || magDefaut);
        if (!MAGASINS_PRINCIPAUX.includes(magasin)) return resultat;

        const rayonBrut = String(data.rayon || data.categorie || data.category || '');
        const titrePropre = nettoyerTitreBrutBanniere(titre);
        const titreNorm = normaliserTexte(`${titrePropre} ${prixUnitaire}`);

        if (/\b(?:pour\s+chiens?|pour\s+chats?|chiens?\s+et\s+chats?|soutien\s+gorge|allaitement)\b/.test(titreNorm)) {
          return resultat;
        }

        const sku = String(data.sku || data.upc || data.gtin || '').trim();
        resultat.push({
          titre: titrePropre,
          titreNorm,
          rayonNorm: normaliserTexte(rayonBrut),
          familleRayon: classerRayonEnFamille(normaliserTexte(rayonBrut)),
          prix,
          prixUnitaire,
          estMultiAchat,
          sku,
          magasin,
          type: (data.type === 'SPÉCIAL' || data.enSpecial || data.special || data.sale) ? 'SPÉCIAL' : 'Régulier',
          image: data.image || data.image_url || data.img || '',
          valideJusqua: data.valideJusqua || data.valid_to || '',
          estAuPoids100g: /100\s*g/.test(normaliserTexte(prixUnitaire))
        });
        return resultat;
      }
    }
    Object.entries(data).forEach(([cle, val]) => {
      if (typeof val === 'object' && val !== null) {
        const magCle = MAGASINS_PRINCIPAUX.includes(normaliserMagasin(cle)) ? normaliserMagasin(cle) : magDefaut;
        extraireProduitsDepuisObjet(val, magCle, resultat);
      }
    });
  }
  return resultat;
}

function chargerBaseMaitre() {
  const cheminBase = path.join(__dirname, 'base_maitre.json');
  baseMaitreListe = [];
  baseMaitreParId = new Map();

  if (!fs.existsSync(cheminBase)) {
    console.log('ℹ️ Aucune base_maitre.json trouvée pour le moment (mode catalogue seul).');
    return;
  }

  try {
    const brut = JSON.parse(fs.readFileSync(cheminBase, 'utf8'));
    for (const [id, entree] of Object.entries(brut)) {
      if (!entree || !entree.nom_maitre || !entree.magasins) continue;

      const nomMaitreNet = nettoyerTitreBrutBanniere(entree.nom_maitre);
      const nomMaitreNorm = normaliserTexte(nomMaitreNet);
      const maitreEstBio = /\b(?:bio|biologique)\b/.test(nomMaitreNorm);
      const coupesMaitre = detecterCoupesDansTitre(nomMaitreNorm);

      const offres = {};
      let imagePrincipale = '';
      let prixMin = Infinity;

      for (const [magBrut, info] of Object.entries(entree.magasins)) {
        const mag = normaliserMagasin(magBrut);
        if (!MAGASINS_PRINCIPAUX.includes(mag)) continue;

        const offreFraiche = info.cle_catalogue && catalogueBrut[info.cle_catalogue]?.offres?.[mag];
        const prixUnitaire = offreFraiche?.prixUnitaire || info.prixUnitaire || '';
        const { prix } = extrairePrixUnitaireReel(offreFraiche?.prix ?? info.prix, prixUnitaire);
        if (!prix || isNaN(prix) || prix <= 0) continue;

        const enSpecial = Boolean(offreFraiche ? offreFraiche.enSpecial : info.enSpecial);
        const image = offreFraiche?.image || info.image || '';
        const titreOffre = nettoyerTitreBrutBanniere(info.nom || entree.nom_maitre);
        const titreOffreNorm = normaliserTexte(`${titreOffre} ${prixUnitaire}`);

        if (!maitreEstBio && /\b(?:bio|biologique)\b/.test(titreOffreNorm)) continue;

        // Empêcher une coupe incompatible (ex: coeurs dans une fiche poitrine)
        if (coupesMaitre.includes('poitrine') && COUPES_ABATS_EXCLUS_PAR_DEFAUT.test(titreOffreNorm)) continue;

        offres[mag] = {
          titre: titreOffre,
          titreNorm: titreOffreNorm,
          prix: parseFloat(prix.toFixed(2)),
          prixUnitaire,
          magasin: mag,
          type: enSpecial ? 'SPÉCIAL' : 'Régulier',
          image,
          valideJusqua: ''
        };

        if (!imagePrincipale && image) imagePrincipale = image;
        if (prix < prixMin) prixMin = prix;
      }

      const nbMagasins = Object.keys(offres).length;
      if (nbMagasins < 2) continue;

      // Écarter les offres aberrantes (> 2.8x le prix minimum dans la même fiche maître)
      for (const [mag, o] of Object.entries(offres)) {
        if (o.prix > prixMin * 2.8 && (o.prix - prixMin) > 4) {
          delete offres[mag];
        }
      }
      if (Object.keys(offres).length < 2) continue;

      const entreeFinale = {
        id,
        nom_maitre: nomMaitreNet,
        nomNorm: nomMaitreNorm,
        marque: entree.marque || '',
        format: entree.format || '',
        categorie: entree.categorie || '',
        image: imagePrincipale,
        prixMin,
        nbMagasins: Object.keys(offres).length,
        magasins: offres
      };

      baseMaitreListe.push(entreeFinale);
      baseMaitreParId.set(id, entreeFinale);
    }

    console.log(`🧠 Base maître chargée : ${baseMaitreListe.length} produits regroupés sur les ${MAGASINS_PRINCIPAUX.length} bannières.`);
  } catch (e) {
    console.error('Erreur lecture base_maitre.json:', e.message);
  }
}

function chargerCatalogues() {
  const cheminPrincipal = path.join(__dirname, 'catalogue.json');
  const items = [];
  catalogueBrut = {};

  if (fs.existsSync(cheminPrincipal)) {
    try {
      catalogueBrut = JSON.parse(fs.readFileSync(cheminPrincipal, 'utf8'));
      extraireProduitsDepuisObjet(catalogueBrut, 'Autre', items);
    } catch (e) {
      console.error('Erreur lecture catalogue.json:', e.message);
    }
  }

  if (items.length === 0) {
    const fichiers = fs.readdirSync(__dirname).filter(
      f => f.endsWith('.json') && f !== 'package.json' && f !== 'package-lock.json' && f !== 'base_maitre.json' && f !== 'echantillon.json'
    );
    fichiers.forEach(fichier => {
      try {
        const contenu = JSON.parse(fs.readFileSync(path.join(__dirname, fichier), 'utf8'));
        const magFichier = normaliserMagasin(fichier.replace('.json', ''));
        extraireProduitsDepuisObjet(contenu, magFichier, items);
      } catch (e) {
        console.error(`Erreur lecture ${fichier}:`, e.message);
      }
    });
  }

  catalogueLocal = items;
  const avecRayon = catalogueLocal.filter(i => i.familleRayon).length;
  console.log(`📦 Catalogue chargé : ${catalogueLocal.length} produits (${MAGASINS_PRINCIPAUX.join(', ')}, dont ${avecRayon} classés par allée).`);

  chargerBaseMaitre();
}

// ==========================================
// 3. CLASSIFICATION UNIVERSELLE PAR ALLÉE
// ==========================================
function classerRayonEnFamille(rayonNorm) {
  if (!rayonNorm) return '';
  if (/(laitier|oeuf|fromage|beurre|creme|yogourt|dairy)/.test(rayonNorm)) return 'laitier';
  if (/(boulangerie|pain|patisserie|bakery)/.test(rayonNorm)) return 'boulangerie';
  if (/(viande|volaille|poisson|fruits de mer|charcuterie|boucherie|meat|poulet|boeuf|porc|saumon|bacon)/.test(rayonNorm)) return 'viande';
  if (/(fruits|legumes|produce|frais)/.test(rayonNorm)) return 'fruits_legumes';
  if (/(surgele|congele|frozen)/.test(rayonNorm)) return 'surgeles';
  if (/(collation|croustille|chocolat|bonbon|biscuit|confiserie|snack)/.test(rayonNorm)) return 'collations';
  if (/(boisson|jus|eau|cafe|the|drink)/.test(rayonNorm)) return 'boissons';
  if (/(epice|assaisonnement|condiment|sauce|huile|vinaigre|garde manger|epicerie|conserve|pates|riz|farine|sucre|sirop)/.test(rayonNorm)) return 'garde_manger';
  return '';
}

function devinerFamilleRequete(reqNorm) {
  if (/(^|\s)(lait|oeufs?|beurre|margarine|fromage|creme|yogourt)\b/.test(reqNorm)) return 'laitier';
  if (/(^|\s)(pain|bagels?|tortillas?|croissants?|brioche)\b/.test(reqNorm)) return 'boulangerie';
  if (/(^|\s)(poulet|boeuf|porc|steak|bacon|jambon|saucisses?|saumon|dinde|veal|veau|cotes)\b/.test(reqNorm)) return 'viande';
  if (/(^|\s)(bananes?|pommes?|oranges?|fraises?|bleuets?|raisins?|brocoli|carottes?|celeri|concombres?|laitue|epinards?|tomates?|oignons?|poivrons?|champignons?|patates?|avocats?)\b/.test(reqNorm) && !reqNorm.includes('sauce') && !reqNorm.includes('jus')) return 'fruits_legumes';
  if (/(^|\s)(huile|vinaigre|sirop|miel|paprika|sel|poivre|origan|cumin|cannelle|pates?|spaghetti|penne|macaroni|fusilli|rigatoni|linguine|riz|farine|sucre|sauce|ketchup|moutarde|mayonnaise|bouillon|soupe|thon)\b/.test(reqNorm)) return 'garde_manger';
  if (/(^|\s)(cafe|the|jus|eau|boisson)\b/.test(reqNorm)) return 'boissons';
  return '';
}

chargerCatalogues();

// ==========================================
// 4. RECHERCHE FLIPP (AVEC VÉRIFICATION DES DATES)
// ==========================================
async function chercherSurFlipp(codePostal, requete) {
  try {
    const cpPropre = (codePostal || 'J8B2C2').replace(/\s+/g, '');
    const aujourdhui = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
    const url = `https://backflipp.wishabi.com/flipp/items/search?locale=fr-ca&postal_code=${encodeURIComponent(cpPropre)}&q=${encodeURIComponent(requete)}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) return [];
    const data = await res.json();
    const items = data.items || [];

    return items
      .map(it => {
        const infosPrix = `${it.pre_price_text || ''} ${it.post_price_text || ''} ${it.price_text || ''}`.trim();
        const { prix } = extrairePrixUnitaireReel(it.current_price, infosPrix);
        if (!it.name || isNaN(prix) || prix <= 0) return null;

        const magasin = normaliserMagasin(it.merchant_name || '');
        if (!MAGASINS_PRINCIPAUX.includes(magasin)) return null;

        const debut = it.valid_from ? String(it.valid_from).slice(0, 10) : '';
        const fin = it.valid_to ? String(it.valid_to).slice(0, 10) : '';
        if (debut && debut > aujourdhui) return null;
        if (fin && fin < aujourdhui) return null;

        const infosNorm = normaliserTexte(infosPrix);
        const estAuPoids100g = /100g/.test(infosNorm) || /\/\s*100/.test(infosNorm);
        const estPrixMembre = /(membre|scene|moi|pc optimum|carte)/.test(infosNorm);
        if (estPrixMembre) return null;

        const titrePropre = nettoyerTitreBrutBanniere(it.name);
        return {
          titre: titrePropre,
          titreNorm: normaliserTexte(`${titrePropre} ${infosPrix}`),
          rayonNorm: '',
          familleRayon: '',
          prix,
          prixUnitaire: infosPrix,
          magasin,
          type: 'SPÉCIAL',
          image: it.clean_image_url || it.clipping_image_url || '',
          valideJusqua: fin,
          estAuPoids100g
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

// ==========================================
// 5. MOTEUR EXACT + BASE MAÎTRE
// ==========================================
function motEstPresent(texte, mot) {
  const variantes = obtenirVariantesMot(mot);

  for (const v of variantes) {
    const regex = new RegExp(`(^|\\s)${v}s?(\\s|$)`);
    if (regex.test(texte)) return true;
    if (v.endsWith('s') && v.length > 3) {
      const sing = v.slice(0, -1);
      if (new RegExp(`(^|\\s)${sing}s?(\\s|$)`).test(texte)) return true;
    }
  }
  return false;
}

function decouperRequete(requeteNorm) {
  const tokens = requeteNorm.split(' ').filter(m => m.length >= 1 && !STOP_WORDS.has(m));
  let motsTexte = tokens.filter(m => !/^\d/.test(m) && m.length >= 2);
  const motsFormat = tokens.filter(m => /^\d/.test(m));

  const sansEmballage = motsTexte.filter(m => !MOTS_EMBALLAGE.has(m));
  if (sansEmballage.length > 0) {
    motsTexte = sansEmballage;
  }

  const sortesPates = ['spaghetti', 'penne', 'macaroni', 'fusilli', 'rigatoni', 'linguine', 'fettuccine', 'rotini', 'lasagne', 'farfalle'];
  if (motsTexte.some(m => sortesPates.includes(m))) {
    motsTexte = motsTexte.filter(m => m !== 'pate' && m !== 'pates');
  }

  return { motsTexte, motsFormat };
}

function formatCorrespond(titre, fmt) {
  if (titre.includes(fmt)) return true;
  if (fmt.endsWith('x')) {
    const nb = fmt.slice(0, -1);
    return new RegExp(`(^|\\s)${nb}(x|\\s|$)`).test(titre);
  }
  return false;
}

function trouverAlimentPrincipal(motsTexte, titreNormComplet) {
  for (const type of TYPES_ALIMENTS_CLES) {
    if (new RegExp(`(^|\\s)${type}s?(\\s|$)`).test(titreNormComplet)) {
      return type;
    }
  }
  const vraiMot = motsTexte.find(
    m => !ADJECTIFS_NON_PRINCIPAUX.has(m) && !MARQUES_NATIONALE_OU_COMMUNE.includes(m) && !MARQUES_MAISON_EXCLUSIVES.includes(m)
  );
  return vraiMot || motsTexte[0];
}

function estFauxPositifConnu(titre, motsTexte) {
  if ((motsTexte.includes('oeuf') || motsTexte.includes('oeufs')) && !motsTexte.includes('kinder')) {
    if (!motsTexte.some(m => /(cuit|ecale|marine|liquide|blancs|poudre|omelette)/.test(m))) {
      if (/\b(cuits?\s+durs?|ecales?|marines?|liquides?|blancs?\s+d\s+oeufs?|omelettes?|presto)\b/.test(titre)) return true;
    }
    if (/\b(kinder|surprise|chocolat|paques)\b/.test(titre)) return true;
  }

  if ((motsTexte.includes('pate') || motsTexte.includes('pates')) && !motsTexte.some(m => /(chat|chats|chien|chiens|animal|animaux|felin|canin)/.test(m))) {
    if (/\b(chat|chats|chien|chiens|animal|animaux|felin|canin|litiere|croquette|croquettes)\b/.test(titre)) return true;
  }

  if (motsTexte.includes('pomme') || motsTexte.includes('pommes')) {
    if (!motsTexte.includes('terre') && /\bpommes?\s+de\s+terre\b/.test(titre)) return true;
  }

  if (motsTexte.includes('beurre') && !motsTexte.some(m => /(arachide|peanut|amande|noisette|reese|mais|popcorn|croustille|chip|biscuit|craquelin)/.test(m))) {
    if (/\b(arachide|arachides|peanut|reese|amande|amandes|noisette|noisettes|cacao|karite|mais\s+souffle|riz\s+souffle|popcorn|croustilles?|chips?|biscuits?|craquelins?|souffle|saveur)\b/.test(titre)) return true;
  }

  if (motsTexte.includes('bacon') && !motsTexte.some(m => /(miette|morceau|trempette|crave|macaroni|plat|repas|croustille|chip|pizza|craquelin)/.test(m))) {
    if (/\b(crave|macaroni|plat|plats|repas|surgele|surgeles|miette|miettes|morceaux|trempette|saucisson|croustilles?|chips?|pizza|pizzas|craquelins?|saveur)\b/.test(titre)) return true;
  }

  if (motsTexte.some(m => /(poulet|pilon|pilons|poitrine|poitrines|cuisse|cuisses)/.test(m))) {
    const demandeAbats = motsTexte.some(m => /(coeur|coeurs|foie|foies|gesier|gesiers)/.test(m));
    if (!demandeAbats && COUPES_ABATS_EXCLUS_PAR_DEFAUT.test(titre)) return true;
    if (/\b(surgele|surgeles|steamers?|healthy\s+choice|vegetaliennes?|laniere|lanieres|pepite|pepites|croquette|croquettes|filets?\s+de\s+poulet\s+pane)\b/.test(titre)) return true;
    const demandeCharcuterie = motsTexte.some(m => /(saucisse|jambon|creton|terrine|sandwich|wrap|salade|burger)/.test(m));
    if (!demandeCharcuterie && /\b(saucisses?|jambon|cretons?|terrine|sandwich|wrap|salade|burger)\b/.test(titre)) return true;
    if (/\b(nouilles?|ramen|instantanee?s?|soupe|bouillon|assaisonnement|epice|sauce|simili|samosas?|pate\s+au\s+poulet|gratin)\b/.test(titre)) {
      return true;
    }
  }

  if (motsTexte.includes('fromage') && !motsTexte.some(m => /(pizza|bagel|brioche|macaroni|craquelin|croustille|sauce)/.test(m))) {
    if (/\b(pizza|pizzas|bagel|bagels|brioche|brioches|cinnabon|glacage|macaroni|craquelin|craquelins|collations?\s+surgelees?)\b/.test(titre)) {
      return true;
    }
  }

  if (motsTexte.includes('jus')) {
    if (/^\s*(?:oranges?|citrons?|limes?)\s+a\s+jus\b/.test(titre)) {
      return true;
    }
  }

  if (motsTexte.includes('pain') && !motsTexte.some(m => /(goberge|dore|ail|banane|chocolat|raisin|cannelle|epice|miche|craquelin|biscotte|chapelure|crouton)/.test(m))) {
    if (/\b(craquelins?|biscottes?|chapelure|croutons?|bretzels?|goberge|dore|ail|texas|eggo|pillsbury|feuillete|bananes?|pepites|chocolat|mini\s+miches?|cannelle|raisins?|surgele|surgeles|cereales?|croque|mais)\b/.test(titre)) return true;
  }

  if ((motsTexte.includes('pate') || motsTexte.includes('pates')) && !motsTexte.some(m => /(tomate|tarte|pizza|feuilletee)/.test(m))) {
    if (/\bpates?\s+(?:de\s+|a\s+)?(tomates?|tarte|pizza|feuilletee|dents?)\b/.test(titre)) return true;
  }

  if (motsTexte.includes('cafe') && !motsTexte.some(m => /(creme|blanchisseur|colorant|filtre|filtres)/.test(m))) {
    if (/\b(creme|blanchisseur|colorant|filtre|filtres)\b/.test(titre)) return true;
  }

  return false;
}

function respecterVariantesStrictes(titreNorm, requeteNorm, motsTexte) {
  if (!motsTexte.some(m => m === 'bio' || m === 'biologique')) {
    if (/\b(?:bio|biologique)\b/.test(titreNorm)) return false;
  }

  if (!motsTexte.includes('lactose')) {
    if (/\bsans\s+lactose\b/.test(titreNorm)) return false;
  }

  if (/\bnon\s+sale\b/.test(requeteNorm)) {
    if (!/\bnon\s+sale\b/.test(titreNorm)) return false;
  } else if (/\bsale\b/.test(requeteNorm)) {
    if (/\b(?:non\s+sale|doux)\b/.test(titreNorm)) return false;
  }

  if (motsTexte.includes('pain')) {
    if (motsTexte.some(m => m === 'brun' || m === 'ble' || m === 'entier')) {
      if (/\bpain\s+blanc\b/.test(titreNorm)) return false;
    }
    if (motsTexte.includes('blanc')) {
      if (/\b(?:brun|ble\s+entier|multigrains?|100%\s+ble)\b/.test(titreNorm)) return false;
    }
  }

  return true;
}

const ALIMENTS_BASE_EXCLUSION = new Set([
  'boeuf', 'porc', 'dinde', 'saumon', 'thon',
  'crevette', 'poisson', 'saucisse', 'jambon', 'bacon', 'fromage', 'pain', 'biscuit',
  'croustille', 'chip', 'sauce', 'soupe', 'jus', 'boisson', 'yogourt', 'gateau',
  'muffin', 'tarte', 'pizza', 'pate', 'riz', 'mais', 'puree', 'nourriture', 'burger',
  'courge', 'boulette', 'carre', 'salade', 'plat', 'accompagnement', 'sidekick',
  'carbonara', 'sucette', 'bonbon', 'feve', 'oeuf', 'cereale', 'rehausseur', 'miette',
  'saucisson', 'barre', 'chocolat', 'creme', 'simili', 'blanchisseur', 'colorant', 'filtre',
  'poivron', 'haricot', 'coquille', 'popcorn', 'craquelin', 'ramen', 'nouille'
]);

function estMatchSecondaire(titreNorm, requeteNorm, motsTexte) {
  const alimentPrincipal = trouverAlimentPrincipal(motsTexte, requeteNorm);
  if (!alimentPrincipal) return false;
  const motsTitre = titreNorm.split(' ');
  const motsRequeteSing = new Set(motsTexte.map(m => m.replace(/s$/, '')));
  const indexAliment = motsTitre.findIndex(w => motEstPresent(w, alimentPrincipal));
  if (indexAliment > 0) {
    const precede = motsTitre.slice(0, indexAliment).some(w => {
      const sing = w.replace(/s$/, '');
      return ALIMENTS_BASE_EXCLUSION.has(sing) && !motsRequeteSing.has(sing);
    });
    if (precede) return true;
  }
  if (new RegExp(`\\b(?:au|aux|a\\s+la|a|saveur(?:\\s+de|\\s+d)?|gout(?:\\s+de|\\s+d)?)\\s+${alimentPrincipal}s?\\b`).test(titreNorm)) {
    return true;
  }
  return false;
}

function chercherDansBaseMaitre(reqNorm) {
  if (baseMaitreListe.length === 0) return [];
  const { motsTexte, motsFormat } = decouperRequete(reqNorm);
  if (motsTexte.length === 0) return [];

  const coupesReq = detecterCoupesDansTitre(reqNorm);
  const marqueReq = detecterMarqueDansTitre(reqNorm);
  const pctReq = (reqNorm.match(/\b\d+(?:[.,]\d+)?%\b/g) || []);

  const resultats = [];
  for (const prod of baseMaitreListe) {
    if (estFauxPositifConnu(prod.nomNorm, motsTexte)) continue;
    if (!respecterVariantesStrictes(prod.nomNorm, reqNorm, motsTexte)) continue;
    if (estMatchSecondaire(prod.nomNorm, reqNorm, motsTexte)) continue;

    // Filtres bloquants sur marque, coupe et pourcentage
    if (marqueReq && !prod.nomNorm.includes(marqueReq)) continue;
    if (coupesReq.length > 0 && !coupesReq.every(c => new RegExp(`(^|\\s)${c}s?(\\s|$)`).test(prod.nomNorm))) continue;
    if (pctReq.length > 0) {
      const pctProd = prod.nomNorm.match(/\b\d+(?:[.,]\d+)?%\b/g) || [];
      if (!pctReq.every(p => pctProd.includes(p))) continue;
    }

    if (prod.nomNorm === reqNorm) {
      resultats.push({ prod, score: 200 });
      continue;
    }

    const tousMots = motsTexte.every(m => motEstPresent(prod.nomNorm, m));
    if (!tousMots) continue;

    const formatsOk = motsFormat.every(f => formatCorrespond(prod.nomNorm, f));
    if (motsFormat.length > 0 && !formatsOk) continue;

    resultats.push({ prod, score: 150 });
  }

  return resultats.sort((a, b) => b.score - a.score);
}

function evaluerPertinence(item, requeteNorm, familleAttendue) {
  const titre = item.titreNorm;
  const motsTitre = titre.split(' ');
  const { motsTexte, motsFormat } = decouperRequete(requeteNorm);
  if (motsTexte.length === 0) return -1;

  if (familleAttendue === 'boulangerie' && item.familleRayon === 'surgeles') return -1;
  if (familleAttendue && item.familleRayon && item.familleRayon !== familleAttendue) {
    const compatibleBoisson = (familleAttendue === 'boissons' && item.familleRayon === 'garde_manger');
    if (!compatibleBoisson) return -1;
  }

  if (motsFormat.some(f => f.endsWith('g')) && item.estAuPoids100g) {
    return -1;
  }

  // NOUVEAU : si la requête précise une marque nationale (ex: "natrel"), elle est OBLIGATOIRE
  const marqueReq = detecterMarqueDansTitre(requeteNorm);
  if (marqueReq && !` ${titre} `.includes(` ${marqueReq} `)) {
    return -1;
  }

  // NOUVEAU : toutes les coupes / sous-types demandés sont OBLIGATOIRES
  const coupesReq = detecterCoupesDansTitre(requeteNorm);
  for (const coupe of coupesReq) {
    if (!new RegExp(`(^|\\s)${coupe}s?(\\s|$)`).test(titre)) {
      return -1;
    }
  }

  const fmtUniteReq = motsFormat.find(f => /\d+(?:un|g|kg|ml|l)$/.test(f));
  if (fmtUniteReq) {
    const typeReq = fmtUniteReq.endsWith('un') ? 'un' : (/(?:g|kg)$/.test(fmtUniteReq) ? 'poids' : 'volume');
    const matchTitre = titre.match(/\b\d+(?:[.,]\d+)?(un|g|kg|ml|l)\b/);
    if (matchTitre) {
      const uT = matchTitre[1];
      const typeTitre = uT === 'un' ? 'un' : (/(?:g|kg)/.test(uT) ? 'poids' : 'volume');
      if (typeReq !== typeTitre) return -1;
    }
  }

  const alimentPrincipal = trouverAlimentPrincipal(motsTexte, requeteNorm);
  if (!motEstPresent(titre, alimentPrincipal)) {
    return -1;
  }

  if (estFauxPositifConnu(titre, motsTexte)) {
    return -1;
  }
  if (!respecterVariantesStrictes(titre, requeteNorm, motsTexte)) {
    return -1;
  }

  const pourcentagesReq = motsFormat.filter(f => f.endsWith('%'));
  if (pourcentagesReq.length > 0) {
    const pourcentagesTitre = titre.match(/\b\d+(?:[.,]\d+)?%\b/g) || [];
    if (pourcentagesTitre.length > 0 && !pourcentagesReq.every(p => pourcentagesTitre.includes(p))) {
      return -1;
    }
  }

  if (alimentPrincipal === 'lait' && !motsTexte.some(m => /(chocolat|fraise|vanille|avoine|amande|soya)/.test(m))) {
    if (/\b(chocolat|fraises?|vanille|avoine|amande|soya)\b/.test(titre)) {
      return -1;
    }
  }

  const alimentsBase = new Set([
    'poulet', 'aile', 'poitrine', 'cuisse', 'boeuf', 'porc', 'dinde', 'saumon', 'thon',
    'crevette', 'poisson', 'saucisse', 'jambon', 'bacon', 'fromage', 'pain', 'biscuit',
    'croustille', 'chip', 'sauce', 'soupe', 'jus', 'boisson', 'yogourt', 'gateau',
    'muffin', 'tarte', 'pizza', 'pate', 'riz', 'mais', 'puree', 'nourriture', 'burger',
    'courge', 'boulette', 'carre', 'salade', 'plat', 'accompagnement', 'sidekick',
    'carbonara', 'sucette', 'bonbon', 'feve', 'oeuf', 'cereale', 'rehausseur', 'miette',
    'saucisson', 'barre', 'chocolat', 'creme', 'simili', 'blanchisseur', 'colorant', 'filtre',
    'poivron', 'haricot', 'coquille'
  ]);

  const motsRequeteSing = new Set(motsTexte.map(m => m.replace(/s$/, '')));
  const indexAliment = motsTitre.findIndex(w => motEstPresent(w, alimentPrincipal));
  const precedeParAutreAliment = indexAliment > 0 && motsTitre
    .slice(0, indexAliment)
    .some(w => {
      const sing = w.replace(/s$/, '');
      return alimentsBase.has(sing) && !motsRequeteSing.has(sing);
    });

  if (precedeParAutreAliment) return -1;

  if (new RegExp(`\\b(?:au|aux|a\\s+la|a|saveur(?:\\s+de|\\s+d)?|gout(?:\\s+de|\\s+d)?)\\s+${alimentPrincipal}s?\\b`).test(titre)) {
    return -1;
  }

  let score = 100;

  const motsUtiles = motsTexte.filter(
    m => m !== alimentPrincipal && !MARQUES_MAISON_EXCLUSIVES.includes(m)
  );
  let nbMotsManquants = 0;
  motsUtiles.forEach(m => {
    if (motEstPresent(titre, m)) {
      score += 20;
    } else {
      nbMotsManquants++;
      score -= 35;
    }
  });

  if (nbMotsManquants > 0 && motsUtiles.length <= 2) {
    return -1;
  }

  if (familleAttendue && item.familleRayon === familleAttendue) score += 35;

  const formatsNonPct = motsFormat.filter(f => !f.endsWith('%'));
  formatsNonPct.forEach(fmt => {
    if (formatCorrespond(titre, fmt)) {
      score += 50;
    } else {
      score -= 40;
    }
  });

  return score;
}

// ==========================================
// 6. ENDPOINTS API
// ==========================================
app.get('/api/suggestions', (req, res) => {
  const qRaw = (req.query.q || '').replace(/^\d+\s*(?:x\b)?\s+/i, '').trim();
  const qNorm = normaliserTexte(qRaw);
  if (qNorm.length < 2) return res.json({ formats: [], produits: [] });

  const magsParam = (req.query.magasins || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
  const magsAutorises = magsParam.length > 0 ? new Set(magsParam) : null;

  const familleAttendue = devinerFamilleRequete(qNorm);
  const groupes = new Map();
  const compteurFormats = new Map();

  const hitsMaitre = chercherDansBaseMaitre(qNorm);
  for (const { prod } of hitsMaitre) {
    const magsDispo = Object.values(prod.magasins).filter(
      o => !magsAutorises || magsAutorises.has(o.magasin.toLowerCase())
    );
    if (magsDispo.length === 0) continue;

    const prixMin = Math.min(...magsDispo.map(o => o.prix));
    const cle = `maitre|${prod.id}`;
    groupes.set(cle, {
      maitreId: prod.id,
      texte: prod.nom_maitre.slice(0, 52),
      image: prod.image || magsDispo.find(o => o.image)?.image || '',
      magasins: new Set(magsDispo.map(o => o.magasin)),
      prixMin,
      estMaitre: true
    });

    const formatsTrouves = prod.nomNorm.match(/\b\d+(?:[.,]\d+)?(?:ml|l|g|kg|un)\b/g) || [];
    formatsTrouves.forEach(f => {
      if (!qNorm.includes(f)) {
        compteurFormats.set(f, (compteurFormats.get(f) || 0) + 2);
      }
    });
  }

  catalogueLocal.forEach(item => {
    if (magsAutorises && !magsAutorises.has(item.magasin.toLowerCase())) return;
    const score = evaluerPertinence(item, qNorm, familleAttendue);
    if (score < 85) return;

    const formatsTrouves = item.titreNorm.match(/\b\d+(?:[.,]\d+)?(?:ml|l|g|kg|un)\b/g) || [];
    formatsTrouves.forEach(f => {
      if (!qNorm.includes(f)) {
        compteurFormats.set(f, (compteurFormats.get(f) || 0) + 1);
      }
    });

    const titrePropre = nettoyerTitreSuggestion(item.titre);
    const titreNormPropre = normaliserTexte(titrePropre);
    const cle = cleRegroupementProduit(titreNormPropre) || signatureProduit(titrePropre) || titreNormPropre;

    if (!groupes.has(cle)) {
      groupes.set(cle, {
        maitreId: null,
        texte: titrePropre.slice(0, 52),
        image: item.image || '',
        magasins: new Set(),
        prixMin: item.prix,
        estMaitre: false
      });
    }
    const g = groupes.get(cle);
    g.magasins.add(item.magasin);
    if (item.prix < g.prixMin) g.prixMin = item.prix;
    if (!g.image && item.image) g.image = item.image;
  });

  const formats = Array.from(compteurFormats.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([f]) => f);

  const produits = Array.from(groupes.values())
    .filter(g => g.magasins.size >= 2)
    .sort((a, b) => (b.estMaitre ? 1 : 0) - (a.estMaitre ? 1 : 0) || b.magasins.size - a.magasins.size || a.prixMin - b.prixMin)
    .slice(0, 8)
    .map(g => ({
      maitreId: g.maitreId,
      texte: g.texte,
      image: g.image,
      nbMagasins: g.magasins.size,
      prixDes: g.prixMin.toFixed(2)
    }));

  res.json({ formats, produits });
});

app.post('/api/preparer-liste', async (req, res) => {
  const { codePostal, articles, exclureEnLigne, magasins } = req.body;
  const magsParam = Array.isArray(magasins)
    ? magasins.map(m => normaliserMagasin(m).toLowerCase())
    : String(magasins || '').split(',').map(m => normaliserMagasin(m).toLowerCase()).filter(Boolean);
  const magsAutorises = magsParam.length > 0 ? new Set(magsParam) : null;

  const lignes = [];

  for (const articleBrut of (articles || [])) {
    const texteOriginal = String(articleBrut || '').trim();
    if (!texteOriginal) continue;

    const matchQte = texteOriginal.match(/^(\d+)\s*(?:x\b)?\s+(.+)$/i);
    const quantite = matchQte ? Math.max(1, parseInt(matchQte[1], 10)) : 1;
    const texteRecherche = matchQte ? matchQte[2].trim() : texteOriginal;
    const reqNorm = normaliserTexte(texteRecherche);
    const familleAttendue = devinerFamilleRequete(reqNorm);
    const { motsTexte, motsFormat } = decouperRequete(reqNorm);
    const requeteFlipp = [...motsTexte, ...motsFormat].join(' ').trim() || texteRecherche;

    const resultatsFlipp = await chercherSurFlipp(codePostal, requeteFlipp);
    const groupes = new Map();

    const ajouterOffre = (titre, prix, magasin, image, type, source, score, maitreId = null) => {
      if (!titre || isNaN(prix) || prix <= 0) return;
      if (!MAGASINS_PRINCIPAUX.includes(magasin)) return;
      if (magsAutorises && !magsAutorises.has(magasin.toLowerCase())) return;
      if (exclureEnLigne && normaliserTexte(titre).includes('lufa')) return;

      const titreNet = nettoyerTitreSuggestion(titre);
      const titreNormNet = normaliserTexte(titreNet);
      const cle = maitreId ? `maitre|${maitreId}` : (cleRegroupementProduit(titreNormNet) || signatureProduit(titreNet) || titreNormNet);

      if (!groupes.has(cle)) {
        groupes.set(cle, {
          maitreId,
          titre: titreNet,
          prixUnitaireArticle: parseFloat(prix.toFixed(2)),
          prixTotalLigne: parseFloat((prix * quantite).toFixed(2)),
          magasins: new Set([magasin]),
          image: image || '',
          type: type || 'Régulier',
          source,
          meilleurScore: score
        });
      } else {
        const g = groupes.get(cle);
        g.magasins.add(magasin);
        if (score > g.meilleurScore) g.meilleurScore = score;
        if (prix < g.prixUnitaireArticle) {
          g.prixUnitaireArticle = parseFloat(prix.toFixed(2));
          g.prixTotalLigne = parseFloat((prix * quantite).toFixed(2));
          // Ne pas écraser le nom maître si l'offre vient de base_maitre
          if (!g.maitreId) g.titre = titreNet;
          if (image) g.image = image;
          if (type) g.type = type;
        }
        if (!g.image && image) g.image = image;
      }
    };

    for (const { prod, score } of chercherDansBaseMaitre(reqNorm)) {
      const offres = Object.values(prod.magasins || {}).filter(
        o => !magsAutorises || magsAutorises.has(o.magasin.toLowerCase())
      );
      for (const o of offres) {
        ajouterOffre(prod.nom_maitre, o.prix, o.magasin, o.image || prod.image, o.type, 'base_maitre', score, prod.id);
      }
    }

    for (const item of [...resultatsFlipp, ...catalogueLocal]) {
      if (!MAGASINS_PRINCIPAUX.includes(item.magasin)) continue;
      const score = evaluerPertinence(item, reqNorm, familleAttendue);
      if (score >= 85) {
        ajouterOffre(item.titre, item.prix, item.magasin, item.image, item.type, item.type === 'SPÉCIAL' ? 'flipp_ou_promo' : 'catalogue', score, null);
      }
    }

    const propositions = Array.from(groupes.values())
      .map(g => ({
        maitreId: g.maitreId,
        titre: g.titre,
        prixUnitaireArticle: g.prixUnitaireArticle,
        prixTotalLigne: g.prixTotalLigne,
        nbSuccursales: g.magasins.size,
        image: g.image,
        type: g.type,
        source: g.source,
        meilleurScore: g.meilleurScore
      }))
      .sort((a, b) => (b.source === 'base_maitre' ? 1 : 0) - (a.source === 'base_maitre' ? 1 : 0) || (b.nbSuccursales - a.nbSuccursales) || (a.prixUnitaireArticle - b.prixUnitaireArticle))
      .slice(0, 8);

    lignes.push({
      id: `ligne_${lignes.length}`,
      texteOriginal,
      texteRecherche,
      quantite,
      selectionne: propositions[0] || {
        maitreId: null,
        titre: texteRecherche,
        prixUnitaireArticle: null,
        prixTotalLigne: null,
        nbSuccursales: 0,
        image: '',
        type: 'Manuel',
        source: 'libre'
      },
      propositions,
      confirme: false
    });
  }

  res.json({ lignes });
});

app.post('/api/calculer', async (req, res) => {
  const { codePostal, articles, articlesBase, maitreIds, exclureEnLigne } = req.body;
  const details = [];

  const collecterOffresPourRequete = async (texteBrut, maitreId = null) => {
    const matchQte = String(texteBrut || '').trim().match(/^(\d+)\s*(?:x\b)?\s+(.+)$/i);
    const quantite = matchQte ? Math.max(1, parseInt(matchQte[1], 10)) : 1;
    const texteRecherche = matchQte ? matchQte[2].trim() : String(texteBrut || '').trim();
    const reqNorm = normaliserTexte(texteRecherche);
    const familleAttendue = devinerFamilleRequete(reqNorm);
    const { motsTexte, motsFormat } = decouperRequete(reqNorm);
    const requeteFlipp = [...motsTexte, ...motsFormat].join(' ').trim() || texteRecherche;

    const parMagasin = {};
    MAGASINS_PRINCIPAUX.forEach(m => { parMagasin[m] = []; });
    const dejaVus = new Set();

    // PRIORITÉ 1 : Verrouillage exact par maitreId si fourni par l'interface
    if (maitreId && baseMaitreParId.has(maitreId)) {
      const prod = baseMaitreParId.get(maitreId);
      for (const offre of Object.values(prod.magasins)) {
        if (!MAGASINS_PRINCIPAUX.includes(offre.magasin)) continue;
        if (exclureEnLigne && offre.titreNorm.includes('lufa')) continue;
        parMagasin[offre.magasin].push({
          maitreId: prod.id,
          titre: quantite > 1 ? `${quantite}x ${offre.titre || prod.nom_maitre}` : (offre.titre || prod.nom_maitre),
          prix: parseFloat((offre.prix * quantite).toFixed(2)),
          prixUnitaire: offre.prixUnitaire,
          type: offre.type,
          magasin: offre.magasin,
          image: offre.image || prod.image,
          valideJusqua: '',
          score: 250
        });
      }
      return { parMagasin, motsFormat };
    }

    // PRIORITÉ 2 : Match strict dans base_maitre.json
    const hitsMaitre = chercherDansBaseMaitre(reqNorm).slice(0, 3);
    for (const { prod, score } of hitsMaitre) {
      for (const offre of Object.values(prod.magasins)) {
        if (!MAGASINS_PRINCIPAUX.includes(offre.magasin)) continue;
        if (exclureEnLigne && offre.titreNorm.includes('lufa')) continue;
        const cleDedup = `${offre.magasin}|${offre.titreNorm}|${offre.prix}`;
        if (dejaVus.has(cleDedup)) continue;
        dejaVus.add(cleDedup);

        parMagasin[offre.magasin].push({
          maitreId: prod.id,
          titre: quantite > 1 ? `${quantite}x ${offre.titre || prod.nom_maitre}` : (offre.titre || prod.nom_maitre),
          prix: parseFloat((offre.prix * quantite).toFixed(2)),
          prixUnitaire: offre.prixUnitaire,
          type: offre.type,
          magasin: offre.magasin,
          image: offre.image || prod.image,
          valideJusqua: '',
          score: score + 50
        });
      }
    }

    // PRIORITÉ 3 : Catalogue local + Flipp strictement filtrés
    const resultatsFlipp = await chercherSurFlipp(codePostal, requeteFlipp);
    [...resultatsFlipp, ...catalogueLocal].forEach(item => {
      if (!MAGASINS_PRINCIPAUX.includes(item.magasin)) return;
      if (exclureEnLigne && item.titreNorm.includes('lufa')) return;

      const score = evaluerPertinence(item, reqNorm, familleAttendue);
      if (score < 85) return;

      const cleDedup = `${item.magasin}|${item.titreNorm}|${item.prix}`;
      if (dejaVus.has(cleDedup)) return;
      dejaVus.add(cleDedup);

      parMagasin[item.magasin].push({
        maitreId: null,
        titre: quantite > 1 ? `${quantite}x ${item.titre}` : item.titre,
        prix: parseFloat((item.prix * quantite).toFixed(2)),
        prixUnitaire: item.prixUnitaire,
        type: item.type,
        magasin: item.magasin,
        image: item.image,
        valideJusqua: item.valideJusqua,
        score
      });
    });

    return { parMagasin, motsFormat };
  };

  for (let i = 0; i < (articles || []).length; i++) {
    const articleBrut = articles[i];
    const baseBrute = (Array.isArray(articlesBase) && articlesBase[i]) ? articlesBase[i] : articleBrut;
    const maitreId = (Array.isArray(maitreIds) && maitreIds[i]) ? maitreIds[i] : null;

    const { parMagasin, motsFormat } = await collecterOffresPourRequete(articleBrut, maitreId);

    // Fallback UNIQUEMENT si on n'a pas de maitreId verrouillé et si la requête n'exige pas de marque nationale
    const magasinsVides = MAGASINS_PRINCIPAUX.filter(m => parMagasin[m].length === 0);
    const marqueExigee = detecterMarqueDansTitre(normaliserTexte(articleBrut));
    if (!maitreId && !marqueExigee && magasinsVides.length > 0 && normaliserTexte(baseBrute) !== normaliserTexte(articleBrut)) {
      const uniteArt = (normaliserTexte(articleBrut).match(/\b\d+(?:[.,]\d+)?(?:un|g|kg|ml|l)\b/) || [])[0] || '';
      const baseSansMarque = baseBrute.replace(/\b(?:compliments|selection|irresistibles|panache|sans\s+nom|le\s+choix\s+du\s+president|pc|menu\s+bleu|great\s+value)\b/gi, ' ').replace(/\s+/g, ' ').trim() || baseBrute;
      const reqSecours = uniteArt && !normaliserTexte(baseSansMarque).includes(uniteArt) ? baseSansMarque + ' ' + uniteArt : baseSansMarque;
      const secours = await collecterOffresPourRequete(reqSecours, null);
      magasinsVides.forEach(m => {
        if (secours.parMagasin[m] && secours.parMagasin[m].length > 0) {
          parMagasin[m] = secours.parMagasin[m];
        }
      });
    }

    const optionsGlobales = [];
    const indexChoixMagasin = {};
    const formatsDemandes = motsFormat.filter(f => !f.endsWith('%'));

    const motsClesArticle = normaliserTexte(articleBrut)
      .split(/\s+/)
      .filter(m => m.length >= 2 && !['de', 'du', 'la', 'le', 'les', 'des', 'et', 'ou', 'en', 'au', 'aux', 'un', 'une', 'par', 'pour', 'avec', 'sans', 'ml', 'kg', 'gr'].includes(m));

    const scorePertinence = (opt) => {
      const t = normaliserTexte(opt.titre || '');
      let s = 0;
      for (const m of motsClesArticle) {
        if (t.includes(m)) s += 1;
      }
      return s;
    };

    const trierPrixPlusBas = (a, b) => {
      const maitreA = (a.score || 0) >= 150 ? 1 : 0;
      const maitreB = (b.score || 0) >= 150 ? 1 : 0;
      if (maitreB !== maitreA) return maitreB - maitreA;
      if (formatsDemandes.length > 0) {
        const normA = normaliserTexte(a.titre);
        const normB = normaliserTexte(b.titre);
        const fmtOkA = formatsDemandes.every(f => formatCorrespond(normA, f)) ? 1 : 0;
        const fmtOkB = formatsDemandes.every(f => formatCorrespond(normB, f)) ? 1 : 0;
        if (fmtOkB !== fmtOkA) return fmtOkB - fmtOkA;
      }
      const pertA = scorePertinence(a);
      const pertB = scorePertinence(b);
      if (pertB !== pertA) return pertB - pertA;
      return a.prix - b.prix;
    };

    MAGASINS_PRINCIPAUX.forEach(mag => {
      parMagasin[mag].sort(trierPrixPlusBas);
      parMagasin[mag] = parMagasin[mag].slice(0, 8);
      indexChoixMagasin[mag] = 0;
      parMagasin[mag].forEach(opt => optionsGlobales.push(opt));
    });

    optionsGlobales.sort(trierPrixPlusBas);

    details.push({
      article: articleBrut,
      maitreId,
      optionsParMagasin: parMagasin,
      indexChoixMagasin,
      optionsGlobales: optionsGlobales.slice(0, 12),
      indexChoixGlobal: 0
    });
  }

  res.json({
    codePostal,
    magasinsPrincipaux: MAGASINS_PRINCIPAUX,
    details
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ Serveur Match Price prêt sur le port ${PORT}`);
});