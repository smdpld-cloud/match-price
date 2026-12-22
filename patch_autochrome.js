const fs = require('fs');
let code = fs.readFileSync('robot_metro_superc.js', 'utf8');

const regexConnect = /const\s+browser\s*=\s*await\s+chromium\.connectOverCDP\(['"]http:\/\/127\.0\.0\.1:9222['"]\)\s*;/;

const nouveauConnect = `let browser;
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  } catch {
    console.log('🚀 Lancement automatique de Chrome en mode débogage...');
    const chromeProc = spawn(chromePath, [
      '--remote-debugging-port=9222',
      \`--user-data-dir=\${DOSSIER_PROFIL}\`,
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check'
    ], { detached: true, stdio: 'ignore' });
    chromeProc.unref();

    for (let i = 0; i < 15; i++) {
      await pauseAleatoire(1000, 1500);
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
        break;
      } catch {}
    }
    if (!browser) throw new Error('Impossible de démarrer Chrome automatiquement sur le port 9222');
  }`;

if (!regexConnect.test(code)) {
  console.error('❌ Expression connectOverCDP introuvable');
  process.exit(1);
}

code = code.replace(regexConnect, nouveauConnect);
fs.writeFileSync('robot_metro_superc.js', code, 'utf8');
console.log('✅ robot_metro_superc.js ouvre maintenant Chrome tout seul !');
