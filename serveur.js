const express = require('express');
const fs = require('fs');
const path = require('path');
const Fuse = require('fuse.js');

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

const MAGASINS_PRINCIPAUX = ['IGA', 'Metro', 'Maxi', 'Super C', 'Provigo', 'Walmart', 'Costco'];

// ==========================================
// 1. SYNONYMES QUÉBÉCOIS & NORMALISATION
// ==========================================
const SYNONYMES_PHRASES = [
  [/\bpates?\s+a\s+dents?\b/g, 'dentifrice'],
  [/\b(?:ceasar|caesar)\b/g, 'cesar'],
  [/\bbeurre\s+de\s+peanuts?\b/g, 'beurre arachide'],
  [/\bpapier\s+(?:de\s+toilette|cul)\b/g, 'papier hygienique'],
  [/\bpatates?\b/g, 'pommes de terre']
];

const GROUPES_SYNONYMES = [
  ['deodorant', 'antisudorifique'],
  ['spray', 'vaporisateur', 'aerosol'],
  ['liqueur', 'boisson'],
  ['saucisse', 'saucisses']
];

const MOTS_EMBALLAGE = new Set([
  'paquet', 'paquets', 'caisse', 'caisses', 'bouteille', 'bouteilles',
  'boite', 'boites', 'sac', 'sacs', 'pot', 'pots', 'bocal', 'bocaux',
  'tube', 'tubes', 'canne', 'cannes', 'conserve', 'conserves'
]);

const STOP_WORDS = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'au', 'aux', 'et', 'en', 'd', 'l', 'a', 'un', 'une', 'pour'
]);

function normaliserTexte(str) {
  let texte = (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\-]/g, ' ')
    .replace(/(\d+)\s*x\s*(\d+)/gi, '$1x $2')
    .replace(/(\d+)\s*%/g, '$1%')
    .replace(/(\d+)\s*(l|ml|g|kg|un)\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [regex, remplacement] of SYNONYMES_PHRASES) {
    texte = texte.replace(regex, remplacement);
  }
  return texte.replace(/\s+/g, ' ').trim();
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

function genererVariantesRequete(reqNorm) {
  const mots = reqNorm.split(' ');
  let variantes = [''];

  for (const mot of mots) {
    const options = obtenirVariantesMot(mot);
    const suivantes = [];
    for (const base of variantes) {
      for (const opt of options) {
        suivantes.push(base ? `${base} ${opt}` : opt);
      }
    }
    variantes = suivantes.slice(0, 4); // Maximum 4 variantes pour rester rapide
  }
  return Array.from(new Set(variantes));
}

function distanceLevenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 3;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cout = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cout);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

// ==========================================
// 2. CHARGEMENT DU CATALOGUE + INDEX FUSE.JS
// ==========================================
let catalogueLocal = [];
let fuseCatalogue = null;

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
      const prix = parseFloat(String(prixBrut).replace(',', '.').replace(/[^0-9.]/g, ''));
      if (!isNaN(prix) && prix > 0) {
        const magasin = normaliserMagasin(data.magasin || data.banniere || data.merchant || data.store || magDefaut);
        const prixUnitaire = String(data.prixUnitaire || data.prix_unitaire || data.unit_price || '');
        const rayonBrut = String(data.rayon || data.categorie || data.category || '');
        resultat.push({
          titre: String(titre).trim(),
          titreNorm: normaliserTexte(String(titre)),
          rayonNorm: normaliserTexte(rayonBrut),
          familleRayon: classerRayonEnFamille(normaliserTexte(rayonBrut)),
          prix,
          prixUnitaire,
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

function chargerCatalogues() {
  const cheminPrincipal = path.join(__dirname, 'catalogue.json');
  const items = [];

  if (fs.existsSync(cheminPrincipal)) {
    try {
      const contenu = JSON.parse(fs.readFileSync(cheminPrincipal, 'utf8'));
      extraireProduitsDepuisObjet(contenu, 'Autre', items);
    } catch (e) {
      console.error('Erreur lecture catalogue.json:', e.message);
    }
  }

  if (items.length === 0) {
    const fichiers = fs.readdirSync(__dirname).filter(f => f.endsWith('.json') && f !== 'package.json' && f !== 'package-lock.json');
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
  fuseCatalogue = new Fuse(catalogueLocal, {
    keys: ['titreNorm'],
    includeScore: true,
    threshold: 0.4,
    ignoreLocation: true,
    minMatchCharLength: 3
  });

  const avecRayon = catalogueLocal.filter(i => i.familleRayon).length;
  console.log(`📦 Catalogue chargé : ${catalogueLocal.length} produits (dont ${avecRayon} classés par allée) + index Fuse.js prêt.`);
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
        const prix = parseFloat(it.current_price);
        if (!it.name || isNaN(prix) || prix <= 0) return null;

        // Bloque les circulaires futures (ex: demain jeudi) ou expirées
        const debut = it.valid_from ? String(it.valid_from).slice(0, 10) : '';
        const fin = it.valid_to ? String(it.valid_to).slice(0, 10) : '';
        if (debut && debut > aujourdhui) return null;
        if (fin && fin < aujourdhui) return null;

        const infosPrix = `${it.pre_price_text || ''} ${it.post_price_text || ''} ${it.price_text || ''}`.trim();
        const infosNorm = normaliserTexte(infosPrix);
        const estAuPoids100g = /100g/.test(infosNorm) || /\/\s*100/.test(infosNorm);
        const estPrixMembre = /(membre|scene|moi|pc optimum|carte)/.test(infosNorm);

        return {
          titre: it.name.trim() + (estPrixMembre ? ' 💳 (Prix carte membre)' : ''),
          titreNorm: normaliserTexte(it.name),
          rayonNorm: '',
          familleRayon: '',
          prix,
          prixUnitaire: infosPrix,
          magasin: normaliserMagasin(it.merchant_name || ''),
          type: 'SPÉCIAL',
          image: it.clean_image_url || it.clipping_image_url || '',
          valideJusqua: fin,
          estAuPoids100g
        };
      })
      .filter(Boolean)
      .filter(it => MAGASINS_PRINCIPAUX.includes(it.magasin));
  } catch {
    return [];
  }
}

// ==========================================
// 5. MOTEUR FLOU + GARDE-FOUS
// ==========================================
function motEstPresentFlou(texte, motsTitre, mot) {
  const variantes = obtenirVariantesMot(mot);

  for (const v of variantes) {
    // 1. Correspondance exacte ou pluriel (rapide)
    const regex = new RegExp(`(^|\\s)${v}s?(\\s|$)`);
    if (regex.test(texte)) return true;
    if (v.endsWith('s') && v.length > 3) {
      const sing = v.slice(0, -1);
      if (new RegExp(`(^|\\s)${sing}s?(\\s|$)`).test(texte)) return true;
    }

    // 2. Tolérance aux fautes de frappe (1 lettre pour 4-6 lettres, 2 lettres pour 7+)
    if (v.length >= 4) {
      const tolerance = v.length >= 7 ? 2 : 1;
      for (const w of motsTitre) {
        if (Math.abs(w.length - v.length) <= tolerance && distanceLevenshtein(w, v) <= tolerance) {
          return true;
        }
      }
    }
  }
  return false;
}

function decouperRequete(requeteNorm) {
  const tokens = requeteNorm.split(' ').filter(m => m.length >= 1 && !STOP_WORDS.has(m));
  let motsTexte = tokens.filter(m => !/^\d/.test(m) && m.length >= 2);
  const motsFormat = tokens.filter(m => /^\d/.test(m));

  // Ignore les mots d'emballage (paquet, bouteilles, caisse...) s'il reste d'autres mots
  const sansEmballage = motsTexte.filter(m => !MOTS_EMBALLAGE.has(m));
  if (sansEmballage.length > 0) {
    motsTexte = sansEmballage;
  }

  // Si l'utilisateur écrit "pates spaghetti", on retire le mot générique "pates"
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

function evaluerPertinence(item, requeteNorm, familleAttendue) {
  const titre = item.titreNorm;
  const motsTitre = titre.split(' ');
  const { motsTexte, motsFormat } = decouperRequete(requeteNorm);
  if (motsTexte.length === 0) return -1;

  // 1. FILTRE D'ALLÉE (RAYON)
  if (familleAttendue && item.familleRayon && item.familleRayon !== familleAttendue) {
    const compatibleBoisson = (familleAttendue === 'boissons' && item.familleRayon === 'garde_manger');
    if (!compatibleBoisson) return -1;
  }

  // 2. Si l'utilisateur demande un poids en grammes (ex: 400g), rejeter les prix au 100g de comptoir
  if (motsFormat.some(f => f.endsWith('g')) && item.estAuPoids100g) {
    return -1;
  }

  // 3. Si l'utilisateur demande un pourcentage (ex: 35%, 2%, 1%), il est obligatoire
  const pourcentages = motsFormat.filter(f => f.endsWith('%'));
  if (pourcentages.length > 0 && !pourcentages.every(p => titre.includes(p))) {
    return -1;
  }

  // 4. Tous les mots principaux doivent correspondre (avec tolérance aux fautes et synonymes)
  const tousPresents = motsTexte.every(m => motEstPresentFlou(titre, motsTitre, m));
  if (!tousPresents) return -1;

  // Distinguer "pommes" (fruit) de "pommes de terre"
  if (motsTexte.includes('pomme') || motsTexte.includes('pommes')) {
    if (!motsTexte.includes('terre') && /\bpommes?\s+de\s+terre\b/.test(titre)) {
      return -1;
    }
  }

  // 5. Retirer la marque au début du titre
  const titreSansMarque = titre
    .replace(/^(?:club house|mccormick|compliments|selection|sans nom|le choix du president|irresistibles|great value|kirkland|surchoix|primo|catelli|barilla|italpasta|quebon|beatrice|natrel|lactantia|olymel|kraft|heinz|hunts|classico|gallo|bertolli|maple lodge|st hubert|la cage|gusta)\s+/, '');

  const parties = titreSansMarque.split(/\b(?:dans|au|aux|avec|saveur|facon|genre)\b|\ba\s+(?:la|l)\b/);
  const sujetPrincipal = parties[0] || titreSansMarque;
  const motsSujet = sujetPrincipal.split(' ');
  const motClePrincipal = motsTexte[0];
  const variantesPrincipal = obtenirVariantesMot(motClePrincipal);

  const indexMot = motsSujet.findIndex(w =>
    variantesPrincipal.some(v =>
      w.startsWith(v.slice(0, 4)) ||
      (v.length >= 4 && distanceLevenshtein(w, v) <= (v.length >= 7 ? 2 : 1))
    )
  );

  const alimentsBase = new Set([
    'poulet', 'aile', 'poitrine', 'cuisse', 'boeuf', 'porc', 'dinde', 'saumon', 'thon',
    'crevette', 'poisson', 'saucisse', 'jambon', 'bacon', 'fromage', 'pain', 'biscuit',
    'croustille', 'chip', 'sauce', 'soupe', 'jus', 'boisson', 'yogourt', 'gateau',
    'muffin', 'tarte', 'pizza', 'pate', 'riz', 'mais', 'puree', 'nourriture', 'burger'
  ]);

  const motsRequeteSing = new Set(motsTexte.map(m => m.replace(/s$/, '')));
  const precedeParAutreAliment = indexMot > 0 && motsSujet
    .slice(0, indexMot)
    .some(w => {
      const sing = w.replace(/s$/, '');
      return alimentsBase.has(sing) && !motsRequeteSing.has(sing);
    });

  if (precedeParAutreAliment) {
    return -1;
  }

  let score = 100;

  if (familleAttendue && item.familleRayon === familleAttendue) {
    score += 50;
  }

  if (indexMot === 0) {
    score += 70;
  } else if (indexMot > 0) {
    score += 30;
  } else {
    score -= 80;
  }

  if (item.type === 'SPÉCIAL') score += 15;

  // Respect strict des formats (ex: 24x 500ml ne se fait plus battre par un 4 L en spécial)
  const formatsNonPct = motsFormat.filter(f => !f.endsWith('%'));
  formatsNonPct.forEach(fmt => {
    if (formatCorrespond(titre, fmt)) {
      score += 50;
    } else {
      score -= 60;
    }
  });

  return score;
}

function chercherCandidatsLocaux(reqNorm) {
  if (!fuseCatalogue) return catalogueLocal;
  const { motsTexte, motsFormat } = decouperRequete(reqNorm);
  const requetePropre = [...motsTexte, ...motsFormat].join(' ').trim();
  if (!requetePropre) return [];

  const variantes = genererVariantesRequete(requetePropre);
  const vus = new Set();
  const resultats = [];

  for (const v of variantes) {
    const hits = fuseCatalogue.search(v, { limit: 450 });
    for (const h of hits) {
      if (!vus.has(h.refIndex)) {
        vus.add(h.refIndex);
        resultats.push(h.item);
      }
    }
  }
  return resultats;
}

// ==========================================
// 6. ENDPOINTS API
// ==========================================
app.get('/api/suggestions', (req, res) => {
  const qRaw = (req.query.q || '').replace(/^\d+\s*(?:x\b)?\s+/i, '').trim();
  const qNorm = normaliserTexte(qRaw);
  if (qNorm.length < 2) return res.json([]);

  const familleAttendue = devinerFamilleRequete(qNorm);
  const candidats = chercherCandidatsLocaux(qNorm);
  const groupes = new Map();

  candidats.forEach(item => {
    const score = evaluerPertinence(item, qNorm, familleAttendue);
    if (score < 80) return;

    const cle = item.titreNorm.split(' ').slice(0, 4).join(' ');
    if (!groupes.has(cle)) {
      groupes.set(cle, {
        texte: item.titre.slice(0, 38),
        magasins: new Set(),
        prixMin: item.prix
      });
    }
    const g = groupes.get(cle);
    g.magasins.add(item.magasin);
    if (item.prix < g.prixMin) g.prixMin = item.prix;
  });

  const resultat = Array.from(groupes.values())
    .sort((a, b) => b.magasins.size - a.magasins.size || a.prixMin - b.prixMin)
    .slice(0, 6)
    .map(g => ({
      texte: g.texte,
      nbMagasins: g.magasins.size,
      prixDes: g.prixMin.toFixed(2)
    }));

  res.json(resultat);
});

app.post('/api/calculer', async (req, res) => {
  const { codePostal, articles, exclureEnLigne } = req.body;
  const details = [];

  for (const articleBrut of (articles || [])) {
    const matchQte = articleBrut.trim().match(/^(\d+)\s*(?:x\b)?\s+(.+)$/i);
    const quantite = matchQte ? Math.max(1, parseInt(matchQte[1], 10)) : 1;
    const texteRecherche = matchQte ? matchQte[2].trim() : articleBrut.trim();
    const reqNorm = normaliserTexte(texteRecherche);
    const familleAttendue = devinerFamilleRequete(reqNorm);

    const { motsTexte, motsFormat } = decouperRequete(reqNorm);
    const requeteFlipp = [...motsTexte, ...motsFormat].join(' ').trim() || texteRecherche;

    const resultatsFlipp = await chercherSurFlipp(codePostal, requeteFlipp);
    const candidatsLocaux = chercherCandidatsLocaux(reqNorm);
    const candidats = [...resultatsFlipp, ...candidatsLocaux];

    const parMagasin = {};
    MAGASINS_PRINCIPAUX.forEach(m => { parMagasin[m] = []; });

    const dejaVus = new Set();

    candidats.forEach(item => {
      if (!MAGASINS_PRINCIPAUX.includes(item.magasin)) return;
      if (exclureEnLigne && item.titreNorm.includes('lufa')) return;

      const score = evaluerPertinence(item, reqNorm, familleAttendue);
      if (score < 0) return;

      const cleDedup = `${item.magasin}|${item.titreNorm}|${item.prix}`;
      if (dejaVus.has(cleDedup)) return;
      dejaVus.add(cleDedup);

      parMagasin[item.magasin].push({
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

    const optionsGlobales = [];
    const indexChoixMagasin = {};

    MAGASINS_PRINCIPAUX.forEach(mag => {
      parMagasin[mag].sort((a, b) => {
        if (Math.abs(b.score - a.score) >= 30) return b.score - a.score;
        return a.prix - b.prix;
      });
      parMagasin[mag] = parMagasin[mag].slice(0, 5);
      indexChoixMagasin[mag] = 0;

      parMagasin[mag].forEach(opt => optionsGlobales.push(opt));
    });

    optionsGlobales.sort((a, b) => {
      if (Math.abs(b.score - a.score) >= 30) return b.score - a.score;
      return a.prix - b.prix;
    });

    details.push({
      article: articleBrut,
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
  console.log(`✅ Serveur Match Price (Fuse.js + filtres) prêt sur le port ${PORT}`);
});