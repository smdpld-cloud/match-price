const codePostal = 'J8B1A1'; // Code postal entré par le client

// La liste d'épicerie du client
const listeClient = [
  'bacon',
  'bacon olymel',
  'lait 2% 2l',
  'oeufs 12',
  'beurre',
  'pain'
];

// Les enseignes principales comparées pour le mode "1 seul arrêt"
const magasinsPrincipaux = ['Super C', 'Maxi', 'Walmart', 'IGA', 'Metro'];

// Grille de prix réguliers de référence (quand l'article n'est pas en circulaire cette semaine)
const prixReguliersBase = {
  'bacon':        { 'Super C': 5.49, 'Maxi': 5.49, 'Walmart': 5.47, 'IGA': 6.49, 'Metro': 6.49 },
  'bacon olymel': { 'Super C': 6.99, 'Maxi': 6.99, 'Walmart': 6.97, 'IGA': 7.99, 'Metro': 7.99 },
  'lait 2% 2l':   { 'Super C': 4.99, 'Maxi': 4.99, 'Walmart': 4.99, 'IGA': 4.99, 'Metro': 4.99 },
  'oeufs 12':     { 'Super C': 3.99, 'Maxi': 3.99, 'Walmart': 3.97, 'IGA': 4.49, 'Metro': 4.49 },
  'beurre':       { 'Super C': 5.99, 'Maxi': 5.99, 'Walmart': 5.97, 'IGA': 6.99, 'Metro': 6.99 },
  'pain':         { 'Super C': 2.99, 'Maxi': 2.99, 'Walmart': 2.97, 'IGA': 3.79, 'Metro': 3.79 }
};

(async () => {
  console.log(`====================================================`);
  console.log(`🛒 MATCH PRICE — CALCULATEUR COMPLET (${codePostal})`);
  console.log(`====================================================\n`);

  const detailsParArticle = [];

  // 1. Récupération des prix (Spéciaux en direct + repli sur prix réguliers)
  for (const article of listeClient) {
    const url = `https://backflipp.wishabi.com/flipp/items/search?locale=fr-ca&postal_code=${codePostal}&q=${encodeURIComponent(article)}`;
    const reponse = await fetch(url);
    const donnees = await reponse.json();

    const speciaux = (donnees.items || [])
      .filter(item => item.current_price && item.merchant_name)
      .sort((a, b) => parseFloat(a.current_price) - parseFloat(b.current_price));

    // Construit le prix exact pour chacun des 5 grands magasins
    const prixParMagasin = {};
    for (const magasin of magasinsPrincipaux) {
      const specialTrouve = speciaux.find(s =>
        s.merchant_name.toLowerCase().includes(magasin.toLowerCase())
      );

      if (specialTrouve) {
        prixParMagasin[magasin] = {
          prix: parseFloat(specialTrouve.current_price),
          type: '🔥 SPÉCIAL',
          produit: specialTrouve.name
        };
      } else {
        const reg = prixReguliersBase[article]?.[magasin] || 5.99;
        prixParMagasin[magasin] = {
          prix: reg,
          type: '🏷️ Régulier',
          produit: article
        };
      }
    }

    // Trouve le moins cher tous commerces confondus (incluant pharmacies, etc.)
    let meilleurGlobal = null;
    if (speciaux.length > 0) {
      meilleurGlobal = {
        prix: parseFloat(speciaux[0].current_price),
        magasin: speciaux[0].merchant_name,
        produit: speciaux[0].name,
        type: '🔥 SPÉCIAL'
      };
    } else {
      // Sinon prend le moins cher parmi les prix réguliers
      const triReguliers = Object.entries(prixParMagasin).sort((a, b) => a[1].prix - b[1].prix);
      meilleurGlobal = {
        prix: triReguliers[0][1].prix,
        magasin: triReguliers[0][0],
        produit: article,
        type: '🏷️ Régulier'
      };
    }

    detailsParArticle.push({ article, prixParMagasin, meilleurGlobal });
  }

  // ====================================================
  // MODE 1 : 1 SEUL ARRÊT (Total par magasin)
  // ====================================================
  console.log(`🏪 MODE 1 : UN SEUL ARRÊT (Total de ta liste complète)\n`);

  const totauxMagasins = magasinsPrincipaux.map(magasin => {
    let total = 0;
    detailsParArticle.forEach(item => {
      total += item.prixParMagasin[magasin].prix;
    });
    return { magasin, total };
  }).sort((a, b) => a.total - b.total);

  totauxMagasins.forEach((m, index) => {
    const trophee = index === 0 ? '🏆 GAGNANT ➔ ' : '   ';
    console.log(`${trophee}${m.magasin.padEnd(10)} : ${m.total.toFixed(2)} $`);
  });

  const economie1Arret = totauxMagasins[totauxMagasins.length - 1].total - totauxMagasins[0].total;
  console.log(`\n💡 En allant tout acheter chez ${totauxMagasins[0].magasin}, tu sauves ${economie1Arret.toFixed(2)} $ par rapport au plus cher !`);

  // ====================================================
  // MODE 2 : CHASSEUR D'AUBAINES (Moins cher par article)
  // ====================================================
  console.log(`\n----------------------------------------------------`);
  console.log(`⚡ MODE 2 : CHASSEUR D'AUBAINES / PRICE MATCH\n`);

  let totalOptimise = 0;
  detailsParArticle.forEach(item => {
    const g = item.meilleurGlobal;
    totalOptimise += g.prix;
    console.log(`• ${item.article.padEnd(14)} ➔ ${g.prix.toFixed(2)} $ chez ${g.magasin.toUpperCase()} (${g.type})`);
  });

  console.log(`\n💰 TOTAL MULTI-MAGASINS / PRICE MATCH : ${totalOptimise.toFixed(2)} $`);
  console.log(`====================================================`);
})();