const fs = require('fs');
const path = require('path');

const MAGASINS_CIBLES = ['IGA', 'Metro', 'Maxi'];

function normaliserTexte(str) {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normaliserMagasin(nomBrut) {
  const n = normaliserTexte(nomBrut);
  if (n.includes('iga')) return 'IGA';
  if (n.includes('metro')) return 'Metro';
  if (n.includes('maxi')) return 'Maxi';
  return nomBrut || 'Autre';
}

function extraireProduits(data, magDefaut = 'Autre', resultat = []) {
  if (!data) return resultat;
  if (Array.isArray(data)) {
    data.forEach(el => extraireProduits(el, magDefaut, resultat));
    return resultat;
  }
  if (typeof data === 'object') {
    const titre = data.titre || data.nom || data.name || data.title || data.produit;
    const prixBrut = data.prix ?? data.price ?? data.current_price;
    if (titre && prixBrut !== undefined) {
      const prix = parseFloat(String(prixBrut).replace(',', '.').replace(/[^0-9.]/g, ''));
      const magasin = normaliserMagasin(data.magasin || data.banniere || data.merchant || magDefaut);
      if (!isNaN(prix) && prix > 0 && MAGASINS_CIBLES.includes(magasin)) {
        resultat.push({
          magasin,
          titre: String(titre).trim(),
          prix
        });
      }
      return resultat;
    }
    Object.entries(data).forEach(([cle, val]) => {
      if (typeof val === 'object' && val !== null) {
        const magCle = MAGASINS_CIBLES.includes(normaliserMagasin(cle)) ? normaliserMagasin(cle) : magDefaut;
        extraireProduits(val, magCle, resultat);
      }
    });
  }
  return resultat;
}

async function lancerTest() {
  const cheminCatalogue = path.join(__dirname, 'catalogue.json');
  const contenu = JSON.parse(fs.readFileSync(cheminCatalogue, 'utf8'));
  const tous = extraireProduits(contenu);

  // Garder uniquement les produits avec "bacon" dans le titre (dédoublonnés)
  const vus = new Set();
  const bacons = [];
  for (const item of tous) {
    if (!normaliserTexte(item.titre).includes('bacon')) continue;
    const cle = `${item.magasin}|${normaliserTexte(item.titre)}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    bacons.push(item);
  }

  console.log(`🥓 Produits contenant "bacon" trouvés (IGA/Metro/Maxi) : ${bacons.length}`);
  const listeTexte = bacons.map((b, i) => `[${i}] ${b.magasin} | ${b.titre} | ${b.prix.toFixed(2)} $`).join('\n');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    fs.writeFileSync('bacon_brut.txt', listeTexte, 'utf8');
    console.log('\n📄 Liste sauvegardée dans "bacon_brut.txt".');
    console.log('👉 Pour que le script fasse le regroupement IA tout seul, ajoute ta clé gratuite Google AI Studio :');
    console.log('   $env:GEMINI_API_KEY="TA_CLE_ICI"; node test_regroupement_bacon.js\n');
    return;
  }

  console.log('🤖 Envoi à Gemini pour regrouper les vrais bacons identiques...');
  const prompt = `Tu es un expert en épicerie au Québec. Voici une liste de produits provenant d'IGA, Metro et Maxi contenant le mot "bacon".
Tâche :
1. IGNORE complètement tout ce qui n'est pas du vrai bacon (ignore les pâtes Knorr, sauces, plats préparés, croustilles, œufs brouillés, etc.).
2. REGROUPE les produits qui sont EXACTEMENT le même produit (même marque, même variété/saveur, même format en grammes) entre IGA, Metro et Maxi.
3. Réponds UNIQUEMENT en JSON valide sous ce format :
[
  {
    "nom_maitre": "Olymel Bacon régulier 375 g",
    "offres": [
      { "magasin": "IGA", "titre": "...", "prix": 5.99 },
      { "magasin": "Maxi", "titre": "...", "prix": 4.99 }
    ]
  }
]

Liste des produits :
${listeTexte}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });

  const data = await res.json();
  const texteJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!texteJson) {
    console.error('❌ Erreur API :', JSON.stringify(data, null, 2));
    return;
  }

  const groupes = JSON.parse(texteJson);
  fs.writeFileSync('bacon_regroupe.json', JSON.stringify(groupes, null, 2), 'utf8');

  const multiMagasins = groupes.filter(g => g.offres && g.offres.length >= 2);
  console.log(`\n✅ Terminé ! ${groupes.length} vrais bacons classés (dont ${multiMagasins.length} reliés dans 2+ magasins).`);
  console.log('📂 Résultat complet sauvegardé dans "bacon_regroupe.json".\n');
  console.log('Aperçu des premiers regroupements multi-magasins :');
  console.log(JSON.stringify(multiMagasins.slice(0, 5), null, 2));
}

lancerTest();