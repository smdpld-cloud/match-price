const fs = require('fs');
let code = fs.readFileSync('nuit.js', 'utf8');
fs.writeFileSync('nuit.js.bak', code, 'utf8');

code = code.replace(
  'nettoyerCatalogue();',
  `nettoyerCatalogue();

  console.log('\\n🧠 Reconstruction de la base maître locale...');
  executerCommande('node regrouper_ia.js --local', true);`
);

code = code.replace(
  "executerCommande('git add catalogue.json', true);",
  "executerCommande('git add catalogue.json base_maitre.json', true);"
);

fs.writeFileSync('nuit.js', code, 'utf8');
console.log('✅ nuit.js mis à jour : regrouper_ia.js --local et base_maitre.json intégrés !');
