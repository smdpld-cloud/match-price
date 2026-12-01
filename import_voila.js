const fs = require('fs');

function extraireProduit(item) {
  const morceaux = item.texte.split('|').map(m => m.trim());
  const badges = ['nouveau', 'en vedette', 'spécial', 'rabais', 'économie', 'meilleur vendeur', 'local', 'offre', 'prix'];

  // Récupère le premier vrai nom de produit (en ignorant les badges et les prix)
  const nom = morceaux.find(m =>
    m.length > 4 &&
    !badges.includes(m.toLowerCase()) &&
    !/^\d+[,.]\d{2}\s*\$/.test(m) &&
    !m.startsWith('(')
  );

  // Cherche le prix n'importe où dans les morceaux, en ignorant le prix unitaire entre parenthèses "(0,28 $ par 100 ml)"
  const morceauPrix = morceaux.find(m => !m.startsWith('(') && /\d+[,.]\d{2}\s*\$/.test(m));

  if (!nom || !morceauPrix) return null;

  const matchPrix = morceauPrix.match(/(\d+[,.]\d{2})\s*\$/);
  if (!matchPrix) return null;

  const prix = parseFloat(matchPrix[1].replace(',', '.'));
  return { nom, prix, image: item.image };
}

let catalogue = {};
try {
  catalogue = JSON.parse(fs.readFileSync('catalogue.json', 'utf-8'));
} catch {}

const fichiers = fs.readdirSync(__dirname).filter(f => f.startsWith('voila_produits') && f.endsWith('.json'));

let ajouts = 0;

for (const fichier of fichiers) {
  const contenu = JSON.parse(fs.readFileSync(fichier, 'utf-8'));
  for (const brut of contenu) {
    const prod = extraireProduit(brut);
    if (!prod) continue;

    const cle = prod.nom.toLowerCase().replace(/\s+/g, ' ').trim();

    if (!catalogue[cle]) {
      catalogue[cle] = { image: prod.image, offres: {} };
    }
    catalogue[cle].image = prod.image;
    catalogue[cle].offres['IGA'] = {
      prix: prod.prix,
      nom: prod.nom,
      image: prod.image
    };
    ajouts++;
  }
}

fs.writeFileSync('catalogue.json', JSON.stringify(catalogue, null, 2), 'utf-8');
console.log(`✅ ${ajouts} produits traités depuis ${fichiers.length} fichiers ! Total dans catalogue.json : ${Object.keys(catalogue).length} produits uniques.`);