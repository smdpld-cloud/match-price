const fs = require('fs');
let code = fs.readFileSync('regrouper_ia.js', 'utf8');

const regex = /const\s+meilleurNom\s*=\s*items\.slice\(\)\.sort\(\(a,\s*b\)\s*=>\s*a\.nom\.length\s*-\s*b\.nom\.length\)\[0\]\.nom;\s*const\s+cleMaitre\s*=\s*slugify\(meilleurNom\);\s*if\s*\(!cleMaitre\)\s*continue;\s*baseMaitre\[cleMaitre\]\s*=\s*\{\s*nom_maitre:\s*meilleurNom,\s*marque:\s*items\[0\]\.marque\s*\|\|\s*'',\s*format:\s*items\[0\]\.format\s*\|\|\s*'',/;

const replacement = `const refItem = items.find(i => i.magasin === 'IGA') || items.slice().sort((a, b) => a.nom.length - b.nom.length)[0];
    const meilleurNom = refItem.nom;
    const cleMaitre = slugify(meilleurNom);
    if (!cleMaitre) continue;

    baseMaitre[cleMaitre] = {
      nom_maitre: meilleurNom,
      marque: refItem.marque || '',
      format: refItem.format || '',`;

if (regex.test(code)) {
  code = code.replace(regex, replacement);
  fs.writeFileSync('regrouper_ia.js', code, 'utf8');
  console.log('✅ IGA défini comme bannière de référence dans regrouper_ia.js !');
} else {
  console.log('⚠️ Lignes exactes :');
  const lines = code.split(/\r?\n/);
  for (let i = 285; i < 306; i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}
