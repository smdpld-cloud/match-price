const fs = require('fs');
let code = fs.readFileSync('robot_iga.js', 'utf8');
if (!fs.existsSync('robot_iga.js.bak2')) fs.writeFileSync('robot_iga.js.bak2', code, 'utf8');

const ancienBloc = `  await ouvrirMenuProduits();

  const liensInitiaux = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('a[href*="/categories/"]'))
      .map(a => decodeURI(a.href.split('?')[0].replace(/\\/$/, '')))
      .filter(href => href.includes('voila.ca/categories/') && /\\/WEB\\d+$/i.test(href));
  });
  for (const l of liensInitiaux) {
    if (estUrlValide(l)) fileRayons.push(l);
  }`;

const nouveauBloc = `  await ouvrirMenuProduits();

  const aspirerLiens = async () => {
    const trouves = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('a[href*="/categories/"]'))
        .map(a => decodeURI(a.href.split('?')[0].replace(/\\/$/, '')))
        .filter(href => href.includes('voila.ca/categories/') && /\\/WEB\\d+$/i.test(href));
    });
    let ajoutes = 0;
    for (const l of trouves) {
      if (estUrlValide(l)) {
        fileRayons.push(l);
        ajoutes++;
      }
    }
    return ajoutes;
  };

  await aspirerLiens();

  // Survole les catégories du menu pour révéler les sous-rayons (niveau 2 et 3)
  const itemsMenu = page.locator('a[href*="/categories/"]:visible');
  const nbItems = Math.min(await itemsMenu.count(), 40);
  for (let i = 0; i < nbItems; i++) {
    await itemsMenu.nth(i).hover({ timeout: 1000, force: true }).catch(() => {});
    await pauseAleatoire(250, 450);
    await aspirerLiens();
  }`;

if (!code.includes('await ouvrirMenuProduits();')) {
  console.log('❌ Bloc introuvable.');
  process.exit(1);
}

code = code.replace(ancienBloc, nouveauBloc);
fs.writeFileSync('robot_iga.js', code, 'utf8');
console.log('✅ Survol automatique des sous-rayons ajouté à robot_iga.js !');
