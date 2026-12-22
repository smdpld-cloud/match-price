const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

const ancien = `const match = motsCat.every(m => new RegExp(\`(^|\\\\s)\${m}s?(\\\\s|$)\`).test(item.nomNorm));`;
const nouveau = `let match = motsCat.every(m => new RegExp(\`(^|\\\\s)\${m}s?(\\\\s|$)\`).test(item.nomNorm));
      if (!match && categorie === 'confiture') {
        match = /\\b(?:confitures?|marmelades?|gelees?)\\b/.test(item.nomNorm) ||
          (/\\btartinades?\\b/.test(item.nomNorm) && /fraise|framboise|bleuet|cerise|abricot|peche|mure|mangue|orange|raisin|prune|figue|canneberge/.test(item.nomNorm));
      }`;

if (!code.includes(ancien)) {
  console.log('❌ Ligne match introuvable dans extraireCandidatsCategorie.');
  process.exit(1);
}

code = code.replace(ancien, nouveau);
fs.writeFileSync('regrouper_ia.js', code, 'utf8');
console.log('✅ Exception confiture (marmelade, gelee, tartinade de fruits) ajoutée !');
