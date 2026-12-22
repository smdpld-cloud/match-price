const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

const ancienFmt = `const fmt = (nomNorm.match(/\\b\\d+(?:[.,]\\d+)?\\s*(?:ml|l|g|kg|un)\\b/) || [])[0]?.replace(/\\s+/g, '') || '';`;
const nouveauFmt = `let fmt = (nomNorm.match(/\\b\\d+(?:[.,]\\d+)?\\s*(?:ml|l|g|kg|un)\\b/) || [])[0]?.replace(/\\s+/g, '') || '';
  if (!fmt) {
    const mRoll = nomNorm.match(/\\b(\\d+)\\s*(?:x\\s*\\d+|rouleaux?|rl)\\b/);
    if (mRoll) fmt = mRoll[1] + 'un';
  }`;

if (!code.includes(ancienFmt)) {
  console.log('❌ Ligne fmt introuvable.');
  process.exit(1);
}

code = code.replace(ancienFmt, nouveauFmt);
fs.writeFileSync('regrouper_ia.js', code, 'utf8');
console.log('✅ Extraction du nombre de rouleaux ajoutée à signatureLocale !');
