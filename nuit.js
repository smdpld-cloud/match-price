const { execSync } = require('child_process');
const fs = require('fs');

const ROBOTS = [
  'robot_metro_superc.js',
  'robot_maxi.js',
  'robot_provigo.js',
  'robot_walmart.js',
  'robot_costco.js',
  'robot_iga.js'
];

function executerCommande(commande, ignorerErreur = false) {
  try {
    execSync(commande, { stdio: 'inherit' });
    return true;
  } catch (err) {
    console.log(`⚠️ Erreur sur "${commande}" : ${err.message}`);
    if (!ignorerErreur) throw err;
    return false;
  }
}

function nettoyerCatalogue() {
  console.log('\n🧹 Nettoyage des anomalies et compression de catalogue.json...');
  const catalogue = JSON.parse(fs.readFileSync('catalogue.json', 'utf-8'));
  let supprimes = 0;

  for (const [cle, produit] of Object.entries(catalogue)) {
    if (!produit || !produit.offres) {
      delete catalogue[cle];
      continue;
    }
    for (const [magasin, offre] of Object.entries(produit.offres)) {
      const plafond = magasin === 'Costco' ? 250 : 120;
      if (!offre || typeof offre.prix !== 'number' || offre.prix < 0.25 || offre.prix > plafond) {
        delete produit.offres[magasin];
        supprimes++;
      }
    }
    if (Object.keys(produit.offres).length === 0) {
      delete catalogue[cle];
    }
  }

  fs.writeFileSync('catalogue.json', JSON.stringify(catalogue));
  console.log(`✅ Catalogue propre : ${Object.keys(catalogue).length} produits uniques (${supprimes} prix aberrants retirés).`);
}

(async () => {
  const debut = new Date();
  console.log(`\n🌙 ====================================================`);
  console.log(`🌙 DÉMARRAGE DE LA MISE À JOUR NOCTURNE (${debut.toLocaleString('fr-CA')})`);
  console.log(`🌙 ====================================================\n`);

  // Ferme tout Chrome résiduel avant de démarrer
  executerCommande('taskkill /F /IM chrome.exe /T >nul 2>&1', true);

  for (const robot of ROBOTS) {
    console.log(`\n🚀 Lancement de ${robot}...`);
    executerCommande(`node ${robot}`, true);
    // S'assure que Chrome est bien fermé avant de passer au magasin suivant (évite les conflits de port 9222)
    executerCommande('taskkill /F /IM chrome.exe /T >nul 2>&1', true);
  }

  nettoyerCatalogue();

  console.log('\n🧠 Reconstruction de la base maître locale...');
  executerCommande('node regrouper_ia.js --local', true);

  // Envoi automatique sur GitHub -> Render redéploie le site pour les clients
  console.log('\n☁️ Envoi du catalogue à jour vers GitHub / Render...');
  const dateJour = new Date().toISOString().split('T')[0];
  executerCommande('git add catalogue.json base_maitre.json', true);
  executerCommande(`git commit -m "Mise a jour automatique nuit ${dateJour}"`, true);
  executerCommande('git push', true);

  const fin = new Date();
  const minutes = Math.round((fin - debut) / 60000);
  console.log(`\n✅ MISE À JOUR TERMINÉE EN ${minutes} MINUTES ! Ton site est à jour pour demain matin.`);
})();