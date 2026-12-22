const fs = require('fs');
let code = fs.readFileSync('serveur.js', 'utf8');

const ancienTri = `    const trierPrixPlusBas = (a, b) => {
      if (formatsDemandes.length > 0) {
        const normA = normaliserTexte(a.titre);
        const normB = normaliserTexte(b.titre);
        const fmtOkA = formatsDemandes.every(f => formatCorrespond(normA, f)) ? 1 : 0;
        const fmtOkB = formatsDemandes.every(f => formatCorrespond(normB, f)) ? 1 : 0;
        if (fmtOkB !== fmtOkA) return fmtOkB - fmtOkA;
      }
      return a.prix - b.prix;
    };`;

const nouveauTri = `    const trierPrixPlusBas = (a, b) => {
      if (formatsDemandes.length > 0) {
        const normA = normaliserTexte(a.titre);
        const normB = normaliserTexte(b.titre);
        const fmtOkA = formatsDemandes.every(f => formatCorrespond(normA, f)) ? 1 : 0;
        const fmtOkB = formatsDemandes.every(f => formatCorrespond(normB, f)) ? 1 : 0;
        if (fmtOkB !== fmtOkA) return fmtOkB - fmtOkA;
      }
      const maitreA = (a.score || 0) >= 100 ? 1 : 0;
      const maitreB = (b.score || 0) >= 100 ? 1 : 0;
      if (maitreB !== maitreA) return maitreB - maitreA;
      return a.prix - b.prix;
    };`;

if (code.includes(ancienTri)) {
  code = code.replace(ancienTri, nouveauTri);
  fs.writeFileSync('serveur.js', code, 'utf8');
  console.log('✅ trierPrixPlusBas mis à jour (priorité base_maitre / référence IGA) !');
} else {
  const regex = /const\s+trierPrixPlusBas\s*=\s*\(a,\s*b\)\s*=>\s*\{[\s\S]*?return\s+a\.prix\s*-\s*b\.prix;\s*\};/;
  if (regex.test(code)) {
    code = code.replace(regex, nouveauTri.trimStart());
    fs.writeFileSync('serveur.js', code, 'utf8');
    console.log('✅ trierPrixPlusBas mis à jour via regex !');
  } else {
    console.log('⚠️ Bloc trierPrixPlusBas non trouvé.');
  }
}
