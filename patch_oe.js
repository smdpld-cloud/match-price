const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

if (!code.includes('.replace(/œ/g, "oe")')) {
  code = code.replace(
    /\.toLowerCase\(\)/g,
    '.toLowerCase().replace(/œ/g, "oe")'
  );
  fs.writeFileSync('regrouper_ia.js', code, 'utf8');
  console.log('✅ Conversion œ -> oe ajoutée dans regrouper_ia.js !');
} else {
  console.log('ℹ️ Conversion déjà présente.');
}
