const fs = require('fs');
let code = fs.readFileSync('robot_iga.js', 'utf8');
if (!fs.existsSync('robot_iga.js.bak')) fs.writeFileSync('robot_iga.js.bak', code, 'utf8');

code = code.replace(
  /for \(let i = 0; i < \d+; i\+\+\) \{/,
  'for (let i = 0; i < 500; i++) {'
);

code = code.replace(
  /if \(enBas && hauteur === hauteurPrec && essaisSansNouveau >= \d+\) break;/,
  'if (enBas && hauteur === hauteurPrec && essaisSansNouveau >= 5) break;'
);

fs.writeFileSync('robot_iga.js', code, 'utf8');
console.log('✅ robot_iga.js mis à jour : 500 scrolls max, arrêt auto après 5 essais vides !');
