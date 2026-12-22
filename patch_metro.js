const fs = require('fs');
let code = fs.readFileSync('serveur.js', 'utf8');
fs.writeFileSync('serveur.js.bak2', code, 'utf8');

let modifs = 0;

// 1. Exclure oeufs cuits durs / marines / liquides
const cibleFauxPos = "if ((motsTexte.includes('oeuf') || motsTexte.includes('oeufs')) && !motsTexte.includes('kinder')) {";
if (code.includes(cibleFauxPos) && !code.includes("cuits?")) {
  code = code.replace(cibleFauxPos, `if ((motsTexte.includes('oeuf') || motsTexte.includes('oeufs')) && !motsTexte.includes('kinder')) {
    if (!motsTexte.some(m => /(cuit|ecale|marine|liquide|blancs|poudre|omelette)/.test(m))) {
      if (/\\b(cuits?\\s+durs?|ecales?|marines?|liquides?|blancs?\\s+d\\s+oeufs?|omelettes?|presto)\\b/.test(titre)) return true;
    }`);
  modifs++;
}

// 2. Exclure craquelins / biscottes / chapelure sur pain
const ciblePain = "if (motsTexte.includes('pain') && !motsTexte.some(m => /(goberge|dore|ail|banane|chocolat|raisin|cannelle|epice|miche)/.test(m))) {";
if (code.includes(ciblePain) && !code.includes("craquelins?")) {
  code = code.replace(ciblePain, `if (motsTexte.includes('pain') && !motsTexte.some(m => /(goberge|dore|ail|banane|chocolat|raisin|cannelle|epice|miche|craquelin|biscotte|chapelure|crouton)/.test(m))) {
    if (/\\b(craquelins?|biscottes?|chapelure|croutons?|bretzels?)\\b/.test(titre)) return true;`);
  modifs++;
}

// 3. Exclure abats et plats surgeles sur poulet
const ciblePoulet = "if (motsTexte.some(m => /(poulet|pilon|pilons|poitrine|poitrines|cuisse|cuisses)/.test(m))) {";
if (code.includes(ciblePoulet) && !code.includes("gesiers?")) {
  code = code.replace(ciblePoulet, `if (motsTexte.some(m => /(poulet|pilon|pilons|poitrine|poitrines|cuisse|cuisses)/.test(m))) {
    if (/\\b(coeurs?|foies?|gesiers?|surgele|surgeles|steamers?|healthy\\s+choice|vegetaliennes?|laniere|lanieres|pepite|pepites|croquette|croquettes|filets?\\s+de\\s+poulet\\s+pane)\\b/.test(titre)) return true;`);
  modifs++;
}

// 4. Verrouiller coupes obligatoires et incompatibilite unite (un vs g/ml)
const ciblePertinence = "const alimentPrincipal = trouverAlimentPrincipal(motsTexte, requeteNorm);";
if (code.includes(ciblePertinence) && !code.includes("coupesObligatoires")) {
  code = code.replace(ciblePertinence, `const coupesObligatoires = ['pilon', 'poitrine', 'cuisse', 'aile', 'filet', 'bagel', 'pita', 'tortilla'];
  for (const coupe of coupesObligatoires) {
    if (motsTexte.some(m => m === coupe || m === coupe + 's') && !motEstPresent(titre, coupe)) {
      return -1;
    }
  }

  const fmtUniteReq = motsFormat.find(f => /\\d+(?:un|g|kg|ml|l)$/.test(f));
  if (fmtUniteReq) {
    const typeReq = fmtUniteReq.endsWith('un') ? 'un' : (/(?:g|kg)$/.test(fmtUniteReq) ? 'poids' : 'volume');
    const matchTitre = titre.match(/\\b\\d+(?:[.,]\\d+)?(un|g|kg|ml|l)\\b/);
    if (matchTitre) {
      const uT = matchTitre[1];
      const typeTitre = uT === 'un' ? 'un' : (/(?:g|kg)/.test(uT) ? 'poids' : 'volume');
      if (typeReq !== typeTitre) return -1;
    }
  }

  const alimentPrincipal = trouverAlimentPrincipal(motsTexte, requeteNorm);`);
  modifs++;
}

// 5. Conserver l'unite lors du repli sur articlesBase
const cibleSecours = "const secours = await collecterOffresPourRequete(baseBrute);";
if (code.includes(cibleSecours)) {
  code = code.replace(cibleSecours, `const uniteArt = (normaliserTexte(articleBrut).match(/\\b\\d+(?:[.,]\\d+)?(?:un|g|kg|ml|l)\\b/) || [])[0] || '';
      const reqSecours = uniteArt && !normaliserTexte(baseBrute).includes(uniteArt) ? baseBrute + ' ' + uniteArt : baseBrute;
      const secours = await collecterOffresPourRequete(reqSecours);`);
  modifs++;
}

fs.writeFileSync('serveur.js', code, 'utf8');
console.log('Modifications appliquees :', modifs, '/ 5');
