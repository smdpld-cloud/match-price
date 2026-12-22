const fs = require('fs');
let code = fs.readFileSync('serveur.js', 'utf8');
let modifs = 0;

// 1. Nettoyer le mot colle "Nouveau" dans nettoyerTitreBrutBanniere
if (code.includes(".replace(/^sale\\s*:\\s*,?\\s*formerly\\s*:\\s*/i, '')") && !code.includes("^nouveau(?=[A-Z")) {
  code = code.replace(
    ".replace(/^sale\\s*:\\s*,?\\s*formerly\\s*:\\s*/i, '')",
    ".replace(/^sale\\s*:\\s*,?\\s*formerly\\s*:\\s*/i, '').replace(/^nouveau(?=[A-ZÀ-Ÿ])/gi, '')"
  );
  modifs++;
}

// 2. Exclure les pains surgeles, pains a l'ail, pains dores et cereales quand on cherche "pain"
if (code.includes("craquelins?|biscottes?|chapelure|croutons?|bretzels?")) {
  code = code.replace(
    "if (/\\b(craquelins?|biscottes?|chapelure|croutons?|bretzels?)\\b/.test(titre)) return true;",
    `if (/\\b(craquelins?|biscottes?|chapelure|croutons?|bretzels?|goberge|dore|ail|texas|eggo|pillsbury|feuillete|bananes?|pepites|chocolat|mini\\s+miches?|cannelle|raisins?|surgele|surgeles|cereales?|croque|mais)\\b/.test(titre)) return true;`
  );
  modifs++;
}

// 3. Rejeter le rayon surgeles quand la recherche demande un produit de boulangerie (pain, bagel, tortilla)
if (code.includes("if (familleAttendue && item.familleRayon && item.familleRayon !== familleAttendue)")) {
  code = code.replace(
    "if (familleAttendue && item.familleRayon && item.familleRayon !== familleAttendue) {",
    `if (familleAttendue === 'boulangerie' && item.familleRayon === 'surgeles') return -1;
  if (familleAttendue && item.familleRayon && item.familleRayon !== familleAttendue) {`
  );
  modifs++;
}

// 4. Retirer les marques maison (Compliments, Selection, Sans nom...) lors du secours dans /api/calculer
const cibleSecours2 = "const reqSecours = uniteArt && !normaliserTexte(baseBrute).includes(uniteArt) ? baseBrute + ' ' + uniteArt : baseBrute;";
if (code.includes(cibleSecours2)) {
  code = code.replace(
    cibleSecours2,
    `const baseSansMarque = baseBrute.replace(/\\b(?:compliments|selection|irresistibles|panache|sans\\s+nom|le\\s+choix\\s+du\\s+president|pc|menu\\s+bleu|great\\s+value)\\b/gi, ' ').replace(/\\s+/g, ' ').trim() || baseBrute;
      const reqSecours = uniteArt && !normaliserTexte(baseSansMarque).includes(uniteArt) ? baseSansMarque + ' ' + uniteArt : baseSansMarque;`
  );
  modifs++;
}

fs.writeFileSync('serveur.js', code, 'utf8');
console.log('Modifications appliquees :', modifs, '/ 4');
