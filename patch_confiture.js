const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

const ancien = `.filter(m => !/^(?:format|economique|rouleau|rouleaux|feuille|feuilles|pli|plis|epaisseur|epaisseurs|double|doubles|deux|triple|un|unite|unites|matelasses|matelasse|ultra)$/.test(m))`;
const nouveau = `.filter(m => !/^(?:format|economique|rouleau|rouleaux|feuille|feuilles|pli|plis|epaisseur|epaisseurs|double|doubles|deux|triple|un|unite|unites|matelasses|matelasse|ultra)$/.test(m))
    .map(m => (m === 'tartinade' && /fraise|framboise|bleuet|cerise|abricot|peche|mure|mangue|orange|raisin|prune|figue|canneberge/.test(nomNorm) ? 'confiture' : m))`;

if (!code.includes(ancien)) {
  console.log('❌ Ligne cible introuvable dans signatureLocale.');
  process.exit(1);
}

code = code.replace(ancien, nouveau);
fs.writeFileSync('regrouper_ia.js', code, 'utf8');
console.log('✅ Fusion tartinade de fruits -> confiture ajoutée dans signatureLocale !');
