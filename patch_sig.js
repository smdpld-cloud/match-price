const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

const ancien = `.filter(m => m.length >= 2 && !STOP_WORDS_LOCAL.has(m) && !MARQUES_MAISON.has(m))`;
const nouveau = `.filter(m => m.length >= 2 && !STOP_WORDS_LOCAL.has(m) && !MARQUES_MAISON.has(m))
    .filter(m => !/^(?:format|economique|rouleau|rouleaux|feuille|feuilles|pli|plis|epaisseur|epaisseurs|double|doubles|deux|triple|un|unite|unites|matelasses|matelasse|ultra)$/.test(m))`;

if (!code.includes(ancien)) {
  console.log('❌ Ligne introuvable dans signatureLocale.');
  process.exit(1);
}

code = code.replace(ancien, nouveau);
fs.writeFileSync('regrouper_ia.js', code, 'utf8');
console.log('✅ Filtre papier/essuie-tout ajouté dans signatureLocale !');
