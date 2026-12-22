const fs = require('fs');
let code = fs.readFileSync('robot_metro_superc.js', 'utf8');
fs.writeFileSync('robot_metro_superc.js.bak', code, 'utf8');

// 1. Accepter les sous-rayons (niveau 1 et niveau 2) en ignorant les pages paginées et filtres
code = code.replace(
  'if (sousSegments.length === 1) {',
  'if (sousSegments.length === 1 || sousSegments.length === 2) {'
);

// 2. Augmenter la limite de pagination de 45 à 80 pages par rayon
code = code.replace(
  'if (!urlSuivante || pageNum >= 45) break;',
  'if (!urlSuivante || pageNum >= 80) break;'
);

fs.writeFileSync('robot_metro_superc.js', code, 'utf8');
console.log('✅ robot_metro_superc.js mis à jour (sous-rayons activés + limite 80 pages)');
