const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

code = code.replace(
  /\.replace\(\/essuie\[- \]\?tout\/g, "essuie tout"\)/g,
  '.replace(/essuie[- ]?tout/g, "essuie tout").replace(/\\b2\\s*plis\\b/g, "2 epaisseurs").replace(/\\bdeux\\s*epaisseurs\\b/g, "2 epaisseurs").replace(/rouleaux\\s*x\\s*/g, "x")'
);

fs.writeFileSync('regrouper_ia.js', code, 'utf8');
console.log('✅ Règles papier/essuie-tout activées dans regrouper_ia.js !');
