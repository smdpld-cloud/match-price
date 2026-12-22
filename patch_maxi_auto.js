const fs = require('fs');
let code = fs.readFileSync('robot_maxi.js', 'utf8');

let modifs = 0;

// 1. Allonger la pause entre les pages (2500-4000 -> 6000-10000 ms)
if (code.includes('pauseAleatoire(2500, 4000)')) {
  code = code.replace('pauseAleatoire(2500, 4000)', 'pauseAleatoire(6000, 10000)');
  modifs++;
}

// 2. Utiliser un vrai clic sur le bouton Suivant à partir de la page 2 (fallback en goto si introuvable)
const ancienGoto = `        const urlPage = pageNum === 1 ? urlRayon : \`\${urlRayon}?page=\${pageNum}\`;
        await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 30000 });`;

const nouveauGoto = `        const urlPage = pageNum === 1 ? urlRayon : \`\${urlRayon}?page=\${pageNum}\`;
        if (pageNum === 1) {
          await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 30000 });
        } else {
          const btnNext = pageRayon.locator('a[aria-label*="suivant" i], a[aria-label*="Next" i], button[aria-label*="suivant" i], a[rel="next"]').first();
          if (await btnNext.count() > 0) {
            await btnNext.scrollIntoViewIfNeeded().catch(() => {});
            await pauseAleatoire(800, 1800);
            await btnNext.click({ timeout: 10000 }).catch(() => pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 30000 }));
            await pageRayon.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
          } else {
            await pageRayon.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 30000 });
          }
        }`;

if (code.includes(ancienGoto)) {
  code = code.replace(ancienGoto, nouveauGoto);
  modifs++;
}

fs.writeFileSync('robot_maxi.js', code, 'utf8');
console.log(`✅ ${modifs} réglage(s) autonomie appliqué(s) dans robot_maxi.js !`);
