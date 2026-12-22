const fs = require('fs');
let code = fs.readFileSync('serveur.js', 'utf8');

const ancienTriRegex = /const\s+trierPrixPlusBas\s*=\s*\(a,\s*b\)\s*=>\s*\{[\s\S]*?return\s+a\.prix\s*-\s*b\.prix;\s*\};/;

const nouveauTri = `const motsClesArticle = normaliserTexte(articleBrut)
      .split(/\\s+/)
      .filter(m => m.length >= 2 && !['de','du','la','le','les','des','et','ou','en','au','aux','un','une','par','pour','avec','sans','ml','kg','gr'].includes(m));

    const scorePertinence = (opt) => {
      const t = normaliserTexte(opt.titre || '');
      let s = 0;
      for (const m of motsClesArticle) {
        if (t.includes(m)) s += 1;
      }
      return s;
    };

    const trierPrixPlusBas = (a, b) => {
      if (formatsDemandes.length > 0) {
        const normA = normaliserTexte(a.titre);
        const normB = normaliserTexte(b.titre);
        const fmtOkA = formatsDemandes.every(f => formatCorrespond(normA, f)) ? 1 : 0;
        const fmtOkB = formatsDemandes.every(f => formatCorrespond(normB, f)) ? 1 : 0;
        if (fmtOkB !== fmtOkA) return fmtOkB - fmtOkA;
      }
      const pertA = scorePertinence(a);
      const pertB = scorePertinence(b);
      if (pertB !== pertA) return pertB - pertA;
      const maitreA = (a.score || 0) >= 100 ? 1 : 0;
      const maitreB = (b.score || 0) >= 100 ? 1 : 0;
      if (maitreB !== maitreA) return maitreB - maitreA;
      return a.prix - b.prix;
    };`;

if (ancienTriRegex.test(code)) {
  code = code.replace(ancienTriRegex, nouveauTri);
  fs.writeFileSync('serveur.js', code, 'utf8');
  console.log('✅ trierPrixPlusBas corrigé : marque et mots-clés prioritaires sur le prix !');
} else {
  console.log('⚠️ Bloc trierPrixPlusBas introuvable.');
}
