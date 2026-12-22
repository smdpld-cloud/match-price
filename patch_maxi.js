const fs = require('fs');
let code = fs.readFileSync('robot_maxi.js', 'utf8');

let modifs = 0;

// 1. Tolérance aux blocages Access Denied (3 -> 5)
if (code.includes('blocagesConsecutifs >= 3')) {
  code = code.replace('blocagesConsecutifs >= 3', 'blocagesConsecutifs >= 5');
  modifs++;
}

// 2. Pause discrétion plus fréquente (20 -> 15)
if (code.includes('pagesTraitees % 20 === 0')) {
  code = code.replace('pagesTraitees % 20 === 0', 'pagesTraitees % 15 === 0');
  modifs++;
}

// 3. Pagination étendue (40 -> 80)
if (code.includes('pageNum <= 40')) {
  code = code.replace('pageNum <= 40', 'pageNum <= 80');
  modifs++;
}

fs.writeFileSync('robot_maxi.js', code, 'utf8');
console.log(`✅ ${modifs} amélioration(s) appliquée(s) dans robot_maxi.js !`);
