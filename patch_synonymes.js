const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');
if (!fs.existsSync('regrouper_ia.js.bak')) fs.writeFileSync('regrouper_ia.js.bak', code, 'utf8');

const snippet = `
function normaliserSynonymes(s) {
  return String(s || '')
    .replace(/shampooing/gi, 'shampoing')
    .replace(/essuie[- ]?tout/gi, 'essuie tout')
    .replace(/\\b2\\s*plis\\b/gi, '2 epaisseurs')
    .replace(/\\bdeux\\s*epaisseurs\\b/gi, '2 epaisseurs')
    .replace(/rouleaux\\s*x\\s*/gi, 'x');
}
`;

if (!code.includes('function normaliserSynonymes')) {
  code = snippet + code;
  code = code.replace(/\.toLowerCase\(\)/g, '.toLowerCase().replace(/shampooing/g, "shampoing").replace(/essuie[- ]?tout/g, "essuie tout")');
  fs.writeFileSync('regrouper_ia.js', code, 'utf8');
  console.log('✅ Synonymes ajoutés dans regrouper_ia.js !');
} else {
  console.log('ℹ️ Synonymes déjà présents.');
}
