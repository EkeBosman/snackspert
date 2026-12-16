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
const LIVE_VERSIE = '1.0.1';

/**
 * Plugins die in dit project staan maar nog NIET in de app in de winkel.
 *
 * Een plugin telt mee in de vingerafdruk. Voeg je er een toe, dan wijkt dit
 * project af van wat er op telefoons staat en komt er niets meer aan — ook
 * geen spoedreparatie. Door ze hier te noemen haalt dit script ze er tijdens
 * het publiceren even uit, zodat een fix de huidige gebruikers wél bereikt.
 *
 * Zodra de build mét die plugin in de winkel staat, haal je hem hier weg en
 * werk je LIVE_VINGERAFDRUKKEN bij.
 */
const LIVE_ZONDER_PLUGINS = ['@sentry/react-native/expo'];
const BRANCH = 'production';
const KANAAL = 'production';

/**
 * De vingerafdruk van de app die nu in de App Store staat.
 *
 * Komt die van dit project daar niet mee overeen, dan weigert elke
 * geïnstalleerde app de update — zonder foutmelding, want vanuit de app gezien
 * is er niets nieuws. Dat is twee keer gebeurd: één keer door een regel in
 * .gitignore, één keer door een script in package.json. Allebei tellen ze mee.
 *
 * Daarom controleert dit script het vooraf in plaats van achteraf te
 * ontdekken dat er niets is aangekomen.
 *
 * Per platform, want iOS en Android hebben elk hun eigen vingerafdruk. Een
 * leeg veld betekent: daar staat nog niets in de winkel, dus niets te
 * controleren.
 *
 * Bij een nieuwe versie in de winkel moet de waarde mee veranderen. Neem hem
 * over uit het veld "Fingerprint" van de build die je hebt ingezonden:
 *
 *   npx eas-cli build:list --platform ios --limit 1
 *   npx eas-cli build:list --platform android --limit 1
 *
 * Reken hem niet hier uit met fingerprint:generate. Dan vergelijkt deze
 * controle dit project met zichzelf, slaat hij nooit meer aan, en haal je de
 * reden weg waarom hij bestaat.
 */
const LIVE_VINGERAFDRUKKEN = {
  ios: 'ac2ca8ca17f905eb1094ddb9bfa0232635ba359f',
  // Nog geen Android-app in de Play Store. Zodra die er is: de waarde uit
  // build:list hier neerzetten, dan controleert dit script hem vanzelf mee.
  android: '',
};

/** De platforms waar iets van in de winkel staat. */
function levendePlatforms() {
  return Object.entries(LIVE_VINGERAFDRUKKEN)
    .filter(([, waarde]) => waarde)
    .map(([naam]) => naam);
}

/** Wat telt er mee in die vingerafdruk — handig bij een mismatch. */
const TELT_MEE = [
  '.gitignore in de projectmap',
  'het "scripts"-blok in package.json',
  'app.json (inclusief version en extra)',
  'eas.json',
  'het icoon en de splash-afbeelding',
  'toegevoegde of bijgewerkte native pakketten',
];

function vingerafdruk(platform) {
  const r = spawnSync('npx', ['expo-updates', 'fingerprint:generate', '--platform', platform], {
    encoding: 'utf8',
  });
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout).hash;
  } catch {
    return null;
  }
}

function lees() {
  return JSON.parse(fs.readFileSync(APP_JSON, 'utf8'));
}

/** De oorspronkelijke tekst van app.json, om later byte-voor-byte terug te zetten. */
const APP_JSON_ORIGINEEL = fs.readFileSync(APP_JSON, 'utf8');

/** Zet app.json tijdelijk in de staat van de app die in de winkel staat. */
function zetLiveStaat() {
  const config = lees();
  config.expo.version = LIVE_VERSIE;
  if (LIVE_ZONDER_PLUGINS.length > 0 && Array.isArray(config.expo.plugins)) {
    config.expo.plugins = config.expo.plugins.filter(p => {
      const naam = Array.isArray(p) ? p[0] : p;
      return !LIVE_ZONDER_PLUGINS.includes(naam);
    });
  }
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
  fs.writeFileSync(APP_JSON, APP_JSON_ORIGINEEL);
  console.log(`\napp.json staat weer zoals het was (versie ${oorspronkelijk}).`);
};
process.on('SIGINT', () => { herstel(); process.exit(130); });
process.on('SIGTERM', () => { herstel(); process.exit(143); });

async function publiceer() {
  if (oorspronkelijk !== LIVE_VERSIE || LIVE_ZONDER_PLUGINS.length > 0) {
    console.log(`app.json tijdelijk op de staat van de winkelversie (${LIVE_VERSIE}) ...`);
    if (LIVE_ZONDER_PLUGINS.length > 0) {
      console.log(`  zonder: ${LIVE_ZONDER_PLUGINS.join(', ')}`);
    }
    zetLiveStaat();
  }

  for (const platform of levendePlatforms()) {
    const huidig = vingerafdruk(platform);
    if (!huidig) {
      console.log(`(vingerafdruk van ${platform} niet te bepalen — controleer na afloop zelf of hij aankomt)`);
      continue;
    }
    if (huidig !== LIVE_VINGERAFDRUKKEN[platform]) {
      console.error(`\n⛔ Gestopt: deze update zou op ${platform} niet aankomen.\n`);
      console.error(`   verwacht : ${LIVE_VINGERAFDRUKKEN[platform]}`);
      console.error(`   nu       : ${huidig}\n`);
      console.error('   Er is iets gewijzigd dat meetelt in de vingerafdruk, en dan');
      console.error('   weigert elke geïnstalleerde app de update. Meestal een van deze:\n');
      for (const t of TELT_MEE) console.error(`     - ${t}`);
      console.error('\n   Draai dit terug, of werk LIVE_VINGERAFDRUKKEN bij als er een');
      console.error('   nieuwe versie in de winkel staat.\n');
      process.exitCode = 1;
      return;
    }
  }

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
    console.log('\n✅ Gepubliceerd.');
    await controleerUitlevering();
    stuurSourceMaps();
  }
}

/**
 * Stuurt de source maps van déze update naar Sentry.
 *
 * De bouwstap in de app regelt dit voor de versie uit de App Store, maar het
 * meeste wat er op telefoons draait komt via updates zoals deze. Zonder dit
 * blijft een stacktrace van die code onleesbaar, en daar hebben we er al
 * genoeg van gezien.
 *
 * Het token staat als geheim bij EAS en dus niet op deze computer. Ontbreekt
 * het, dan slaat dit over met een nette melding in plaats van te mislukken:
 * de update zelf is dan allang verstuurd.
 */
function stuurSourceMaps() {
  if (!fs.existsSync(path.join(__dirname, '..', 'dist'))) return;

  if (!process.env.SENTRY_AUTH_TOKEN) {
    console.log('\n(source maps niet verstuurd: SENTRY_AUTH_TOKEN staat niet in je omgeving.');
    console.log(' Stacktraces van deze update blijven daardoor onleesbaar in Sentry.');
    console.log(' Zet hem eenmalig: export SENTRY_AUTH_TOKEN=<token>)');
    return;
  }

  console.log('\nSource maps naar Sentry sturen ...');
  const r = spawnSync('npx', ['@sentry/expo-upload-sourcemaps', 'dist'], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.log('(dat is niet gelukt — de update is wel gewoon verstuurd)');
  }
}

/**
 * Vraagt de updateserver wat hij aan de app aanbiedt.
 *
 * Publiceren en uitleveren zijn twee verschillende dingen. Een update kan
 * keurig op de server staan en toch aan niemand worden gegeven — dat gebeurde
 * toen de maandlimiet van het Expo-abonnement vol was. De uitvoer zei
 * "verstuurd", de telefoons kregen niets, en er was van buitenaf niets te zien.
 *
 * Dit stelt dezelfde vraag als de app zelf stelt, zodat je het meteen weet.
 */
async function controleerUitlevering() {
  const url = lees().expo.updates && lees().expo.updates.url;
  if (!url) return;

  for (const platform of levendePlatforms()) {
    await controleerPlatform(url, platform, LIVE_VINGERAFDRUKKEN[platform]);
  }
}

/** Vraagt voor één platform wat de server aanbiedt. */
async function controleerPlatform(url, platform, runtime) {
  let resp;
  try {
    resp = await fetch(url, {
      headers: {
        'expo-platform': platform,
        'expo-runtime-version': runtime,
        'expo-channel-name': KANAAL,
        'expo-protocol-version': '1',
        'expo-api-version': '1',
        'expo-expect-signature': 'false',
        accept: 'multipart/mixed, application/expo+json, application/json',
      },
    });
  } catch (e) {
    console.log(`\n(kon voor ${platform} niet nakijken of hij wordt uitgeleverd:`);
    console.log(` ${e instanceof Error ? e.message : e})`);
    return;
  }

  if (resp.status === 200) {
    console.log(`   ${platform}: de server levert hem ook echt uit.`);
    console.log('   Gebruikers krijgen hem bij hun volgende start (soms pas bij de tweede).');
    return;
  }

  console.error(`\n⚠️  Gepubliceerd, maar er wordt niets uitgeleverd op ${platform}.\n`);
  if (resp.status === 429) {
    const tekst = await resp.text().catch(() => '');
    console.error('   De maandlimiet van je Expo-abonnement is vol:');
    console.error(`   ${tekst.trim().slice(0, 200)}`);
    console.error('\n   Zolang dit zo is krijgt niemand deze update, ook jij niet.');
    console.error('   Kijk op expo.dev onder Settings → Billing.\n');
  } else if (resp.status === 204) {
    // Geen update voor deze runtime. Precies de stille mislukking waar dit
    // script voor bestaat: publiceren lukt, uitleveren gebeurt nooit.
    console.error(`   De server kent geen update voor runtime ${runtime}.`);
    console.error(`   Meestal klopt LIVE_VINGERAFDRUKKEN.${platform} in dit bestand dan`);
    console.error('   niet met de build die in de winkel staat. Haal de juiste waarde');
    console.error('   op uit het veld "Fingerprint" van:');
    console.error(`     npx eas-cli build:list --platform ${platform} --limit 1\n`);
  } else {
    console.error(`   De updateserver antwoordde met ${resp.status}.`);
    console.error('   Controleer of het kanaal naar de juiste branch wijst:');
    console.error(`     npx eas-cli channel:view ${KANAAL}\n`);
  }
  process.exitCode = 1;
}

(async () => {
  try {
    await publiceer();
  } finally {
    herstel();
  }
})();
