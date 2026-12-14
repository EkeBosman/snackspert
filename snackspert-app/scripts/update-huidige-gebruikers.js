#!/usr/bin/env node
/**
 * Stuur de huidige code als update naar de mensen die de app NU al hebben.
 *
 * Waarom dit script bestaat:
 *
 * expo-updates bepaalt met een vingerafdruk of een update bij een
 * geïnstalleerde app past. Het versienummer in app.json telt daarin mee. Staat
 * app.json op 1.0.1 terwijl in de App Store 1.0.0 draait, dan wijkt die
 * vingerafdruk af en weigert elke geïnstalleerde app de update — zonder
 * foutmelding, want vanuit de app gezien is er niets nieuws.
 *
 * Dit script zet de versie daarom even terug op die van de live app,
 * publiceert, en zet hem daarna hoe dan ook weer terug. Ook als er iets
 * misgaat of je het afbreekt.
 *
 * Gebruik:
 *   node scripts/update-huidige-gebruikers.js "korte omschrijving"
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const APP_JSON = path.join(__dirname, '..', 'app.json');

// De versie die nu in de App Store staat. Breng je een nieuwe versie uit, dan
// verandert deze mee.
const LIVE_VERSIE = '1.0.0';
const BRANCH = 'production';

function lees() {
  return JSON.parse(fs.readFileSync(APP_JSON, 'utf8'));
}

function zetVersie(versie) {
  const config = lees();
  config.expo.version = versie;
  fs.writeFileSync(APP_JSON, JSON.stringify(config, null, 2) + '\n');
}

const bericht = process.argv[2];
if (!bericht) {
  console.error('Geef een korte omschrijving mee, bijvoorbeeld:\n' +
    '  node scripts/update-huidige-gebruikers.js "navigatie naar het juiste restaurant"\n');
  process.exit(1);
}

const oorspronkelijk = lees().expo.version;

if (oorspronkelijk === LIVE_VERSIE) {
  console.log(`app.json staat al op ${LIVE_VERSIE}; niets om te wisselen.\n`);
}

// Ook bij Ctrl+C de versie terugzetten.
let hersteld = false;
const herstel = () => {
  if (hersteld) return;
  hersteld = true;
  zetVersie(oorspronkelijk);
  console.log(`\napp.json staat weer op ${oorspronkelijk}.`);
};
process.on('SIGINT', () => { herstel(); process.exit(130); });
process.on('SIGTERM', () => { herstel(); process.exit(143); });

try {
  console.log(`Versie tijdelijk van ${oorspronkelijk} naar ${LIVE_VERSIE} ...`);
  zetVersie(LIVE_VERSIE);

  console.log(`Publiceren naar branch "${BRANCH}" ...\n`);
  const r = spawnSync(
    'npx',
    ['eas-cli', 'update', '--branch', BRANCH, '--message', bericht],
    { stdio: 'inherit' }
  );

  if (r.status !== 0) {
    console.error('\nPubliceren is niet gelukt. Er is niets verstuurd.');
    process.exitCode = r.status ?? 1;
  } else {
    console.log('\n✅ Verstuurd naar de mensen die de app al hebben.');
    console.log('   Zij krijgen hem bij hun volgende start (soms pas bij de tweede).');
  }
} finally {
  herstel();
}
