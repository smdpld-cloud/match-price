const fs = require('fs');
let code = fs.readFileSync('robot_provigo.js', 'utf8');

let modifs = 0;

if (code.includes('pageNum <= 45')) {
  code = code.replace('pageNum <= 45', 'pageNum <= 80');
  modifs++;
}
if (code.includes('blocagesConsecutifs >= 3')) {
  code = code.replace('blocagesConsecutifs >= 3', 'blocagesConsecutifs >= 5');
  modifs++;
}
if (code.includes('pagesTraitees % 20 === 0')) {
  code = code.replace('pagesTraitees % 20 === 0', 'pagesTraitees % 15 === 0');
  modifs++;
}

fs.writeFileSync('robot_provigo.js', code, 'utf8');
console.log(`✅ ${modifs} amélioration(s) appliquée(s) dans robot_provigo.js !`);
