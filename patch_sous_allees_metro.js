const fs = require('fs');
let code = fs.readFileSync('robot_metro_superc.js', 'utf8');
fs.writeFileSync('robot_metro_superc.js.bak2', code, 'utf8');

const ancienBloc = `    console.log(\`📂 \${liensAllees.length} rayons détectés chez \${banniere.nom}.\`);`;

const nouveauBloc = `    // Découverte automatique des sous-allées (niveau 2) à l'intérieur de chaque rayon principal
    const sousAlleesSet = new Set();
    for (const urlParent of liensAllees) {
      try {
        await page.goto(urlParent, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await pauseAleatoire(1800, 2800);
        await attendreSiCloudflare(page);
        const enfants = await page.evaluate((parentUrl) => {
          const prefixe = parentUrl.replace(/\\/$/, '') + '/';
          return Array.from(document.querySelectorAll('a[href*="/allees/"]'))
            .map(a => a.href.split('?')[0].replace(/\\/$/, ''))
            .filter(h => h.startsWith(prefixe) && !h.includes('-page-') && h.slice(prefixe.length).split('/').filter(Boolean).length === 1);
        }, urlParent);
        if (enfants.length > 0) {
          enfants.forEach(e => sousAlleesSet.add(e));
        } else {
          sousAlleesSet.add(urlParent);
        }
      } catch {
        sousAlleesSet.add(urlParent);
      }
    }
    if (sousAlleesSet.size > 0) {
      liensAllees = Array.from(sousAlleesSet);
    }
    console.log(\`📂 \${liensAllees.length} sous-rayons complets détectés chez \${banniere.nom}.\`);`;

if (!code.includes(ancienBloc)) {
  console.error('❌ Bloc cible introuvable dans robot_metro_superc.js');
  process.exit(1);
}

code = code.replace(ancienBloc, nouveauBloc);
fs.writeFileSync('robot_metro_superc.js', code, 'utf8');
console.log('✅ robot_metro_superc.js mis à jour : découverte automatique des sous-rayons activée !');
