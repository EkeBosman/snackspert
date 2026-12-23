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

/**
 * Elke app-versie die op dit moment bij gebruikers op het toestel staat.
 *
 * Er zijn er bijna altijd meer dan één: wie net heeft bijgewerkt zit op de
 * nieuwste, de rest nog op de vorige. Een update bereikt alleen de versie
 * waarvan de vingerafdruk klopt, dus dit script publiceert voor elke versie
 * in deze lijst apart. Laat je er een weg, dan krijgt die groep stilzwijgend
 * niets — en dat is precies hoe je een reparatie aan de helft van je
 * gebruikers mist.
 *
 * Per versie:
 *  - versie          wat er in app.json moet staan voor die build
 *  - zonderPlugins   plugins die in dit project zitten maar nog niet in die
 *                    build; ze tellen mee in de vingerafdruk en moeten er
 *                    tijdens het publiceren dus even uit
 *  - zonderInstellingen  instellingen die ná die build zijn toegevoegd. Ook die
 *                    tellen mee in de vingerafdruk. Twee vormen:
 *                      "android.newArchEnabled"            — pad in expo
 *                      "plugin:expo-splash-screen.android" — in de opties
 *                                                            van een plugin
 *  - vingerafdrukken per platform, overgenomen uit het veld "Fingerprint" van
 *                    de build zelf. Niet hier uitrekenen: dan vergelijkt de
 *                    controle het project met zichzelf en slaat hij nooit
 *                    meer aan.
 *
 *     npx eas-cli build:list --platform ios --limit 1
 *
 * Een versie die niemand meer draait haal je weg. Een lege vingerafdruk
 * betekent: op dat platform staat deze versie niet in de winkel.
 */
const WINKELVERSIES = [
  {
    versie: '1.0.3',
    zonderPlugins: [],
    zonderInstellingen: [],
    vingerafdrukken: {
      // Overgenomen uit het veld Fingerprint van build 013778cb
      // (versiecode 6, commit 1fec6cf).
      android: 'e20486b02009ddf958e9a153e04d740e62dec6c1',
      // Op iOS bestaat 1.0.3 nog niet; daar staat 1.0.2 in de winkel.
      ios: '',
    },
  },
  {
    versie: '1.0.2',
    zonderPlugins: [],
    // Beide pas toegevoegd op 23 december, nadat build 11 en versiecode 5 al
    // in de winkel stonden.
    zonderInstellingen: ['plugin:expo-splash-screen.android', 'android.newArchEnabled'],
    vingerafdrukken: {
      ios: '0d7bb72cd115016f126512347cda8433f6f079c2',
      android: 'e2ccf6506147bd3557792a336d8c52c8568d9d08',
    },
  },
  {
    versie: '1.0.1',
    zonderPlugins: ['@sentry/react-native/expo'],
    zonderInstellingen: ['plugin:expo-splash-screen.android', 'android.newArchEnabled'],
    vingerafdrukken: {
      ios: 'ac2ca8ca17f905eb1094ddb9bfa0232635ba359f',
      // Op Android heeft 1.0.1 nooit bestaan: die ging van 1.0.0 (open test,
      // 8 december) rechtstreeks naar 1.0.2.
      android: '',
    },
  },
];

const BRANCH = 'production';
const KANAAL = 'production';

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

/** Zet app.json tijdelijk in de staat van één winkelversie. */
function zetStaat(winkelversie) {
  const config = JSON.parse(APP_JSON_ORIGINEEL);
  config.expo.version = winkelversie.versie;
  if (winkelversie.zonderPlugins.length > 0 && Array.isArray(config.expo.plugins)) {
    config.expo.plugins = config.expo.plugins.filter(p => {
      const naam = Array.isArray(p) ? p[0] : p;
      return !winkelversie.zonderPlugins.includes(naam);
    });
  }
  for (const pad of winkelversie.zonderInstellingen ?? []) {
    verwijderInstelling(config.expo, pad);
  }
  fs.writeFileSync(APP_JSON, JSON.stringify(config, null, 2) + '\n');
}

/**
 * Haalt één instelling uit de configuratie.
 *
 * Staat een pad er niet (meer) in, dan gebeurt er niets: de instelling is dan
 * al weg, en dat is precies de bedoelde eindtoestand. Ga je de mist in, dan
 * vangt de vingerafdrukcontrole dat alsnog — die vergelijkt met de waarde uit
 * de build zelf en weigert te publiceren als het niet klopt.
 */
function verwijderInstelling(expo, pad) {
  if (pad.startsWith('plugin:')) {
    const [naam, ...rest] = pad.slice('plugin:'.length).split('.');
    const plugin = (expo.plugins ?? []).find(p => Array.isArray(p) && p[0] === naam);
    if (!plugin || !plugin[1]) return;
    verwijderPad(plugin[1], rest);
    return;
  }
  verwijderPad(expo, pad.split('.'));
}

function verwijderPad(doel, delen) {
  let hier = doel;
  for (const deel of delen.slice(0, -1)) {
    if (!hier || typeof hier !== 'object') return;
    hier = hier[deel];
  }
  if (hier && typeof hier === 'object') delete hier[delen[delen.length - 1]];
}

/** De platforms waarvoor deze winkelversie in de winkel staat. */
function platformsVan(winkelversie) {
  return Object.entries(winkelversie.vingerafdrukken)
    .filter(([, waarde]) => waarde)
    .map(([naam]) => naam);
}

const argument = process.argv[2];
const alleenControle = argument === '--controleer';

// Een onbekende vlag is géén omschrijving. Zonder deze controle nam een oudere
// versie van dit script "--controleer" op als tekst en publiceerde het naar
// alle gebruikers. Liever stoppen dan iets versturen wat niemand bedoelde.
if (!alleenControle && argument && argument.startsWith('--')) {
  console.error(`Onbekende optie: ${argument}\n`);
  console.error('Bedoelde je een van deze?\n');
  console.error('  node scripts/update-huidige-gebruikers.js --controleer');
  console.error('  node scripts/update-huidige-gebruikers.js "korte omschrijving"\n');
  process.exit(1);
}

const bericht = alleenControle ? null : argument;
if (!alleenControle && !bericht) {
  console.error('Geef een korte omschrijving mee, bijvoorbeeld:\n' +
    '  node scripts/update-huidige-gebruikers.js "navigatie naar het juiste restaurant"\n\n' +
    'Of controleer eerst of alle winkelversies nog bereikbaar zijn:\n' +
    '  node scripts/update-huidige-gebruikers.js --controleer\n');
  process.exit(1);
}

const oorspronkelijk = lees().expo.version;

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

async function publiceerAlles() {
  let gelukt = 0;

  for (const winkelversie of WINKELVERSIES) {
    const platforms = platformsVan(winkelversie);
    if (platforms.length === 0) continue;

    console.log(`\n── versie ${winkelversie.versie} (${platforms.join(', ')}) ──`);
    if (winkelversie.zonderPlugins.length > 0) {
      console.log(`   zonder: ${winkelversie.zonderPlugins.join(', ')}`);
    }
    zetStaat(winkelversie);

    if (!(await publiceerVoor(winkelversie, platforms))) {
      console.error('\nGestopt. De versies hierna zijn niet meer geprobeerd.');
      process.exitCode = 1;
      return;
    }
    gelukt++;
  }

  if (gelukt === 0) {
    console.error('Geen enkele winkelversie had een vingerafdruk; er is niets verstuurd.');
    process.exitCode = 1;
  } else {
    console.log(`\n✅ Klaar: ${gelukt} van de ${WINKELVERSIES.length} versies bediend.`);
  }
}

/** Publiceert voor één winkelversie. Geeft false als er iets misging. */
async function publiceerVoor(winkelversie, platforms) {
  for (const platform of platforms) {
    const huidig = vingerafdruk(platform);
    if (!huidig) {
      console.log(`   (vingerafdruk van ${platform} niet te bepalen — controleer na afloop zelf)`);
      continue;
    }
    if (huidig !== winkelversie.vingerafdrukken[platform]) {
      console.error(`\n⛔ Gestopt: deze update zou op ${platform} niet aankomen.\n`);
      console.error(`   verwacht : ${winkelversie.vingerafdrukken[platform]}`);
      console.error(`   nu       : ${huidig}\n`);
      console.error('   Er is iets gewijzigd dat meetelt in de vingerafdruk, en dan');
      console.error('   weigert elke geïnstalleerde app de update. Meestal een van deze:\n');
      for (const t of TELT_MEE) console.error(`     - ${t}`);
      console.error('\n   Draai dit terug, of werk WINKELVERSIES bij als er een nieuwe');
      console.error('   versie in de winkel staat.\n');
      return false;
    }
  }

  const r = spawnSync(
    'npx',
    ['eas-cli', 'update', '--branch', BRANCH, '--message', bericht],
    { stdio: 'inherit' }
  );

  if (r.status !== 0) {
    console.error(`\nPubliceren voor ${winkelversie.versie} is niet gelukt.`);
    return false;
  }

  console.log(`\n✅ ${winkelversie.versie} gepubliceerd.`);
  await controleerUitlevering(winkelversie, platforms);
  stuurSourceMaps();
  return true;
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
async function controleerUitlevering(winkelversie, platforms) {
  const url = lees().expo.updates && lees().expo.updates.url;
  if (!url) return;

  for (const platform of platforms) {
    await controleerPlatform(url, platform, winkelversie.vingerafdrukken[platform]);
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
    console.error(`   Meestal klopt de vingerafdruk voor ${platform} in WINKELVERSIES dan`);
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

/**
 * Rekent voor elke winkelversie de vingerafdruk uit en vergelijkt hem, zonder
 * iets te publiceren.
 *
 * Bij publiceren stopt het script bij de eerste versie die niet klopt, dus
 * dan blijven de versies daarna ongetest. Hiermee zie je ze allemaal in één
 * keer — handig na een wijziging in app.json, en vóór een release.
 */
function controleerAlles() {
  let fout = 0;

  for (const winkelversie of WINKELVERSIES) {
    const platforms = platformsVan(winkelversie);
    zetStaat(winkelversie);
    console.log(`\n── versie ${winkelversie.versie} (${platforms.join(', ')}) ──`);

    for (const platform of platforms) {
      const huidig = vingerafdruk(platform);
      const verwacht = winkelversie.vingerafdrukken[platform];
      if (!huidig) {
        console.log(`   ${platform}: vingerafdruk niet te bepalen`);
        fout++;
      } else if (huidig === verwacht) {
        console.log(`   ${platform}: bereikbaar`);
      } else {
        console.log(`   ${platform}: ONBEREIKBAAR`);
        console.log(`      verwacht : ${verwacht}`);
        console.log(`      nu       : ${huidig}`);
        fout++;
      }
    }
  }

  console.log(fout === 0
    ? '\n✅ Alle winkelversies krijgen een update die je nu publiceert.'
    : `\n⛔ ${fout} keer niet bereikbaar. Publiceren zou daar niet aankomen.`);
  if (fout > 0) process.exitCode = 1;
}

(async () => {
  try {
    if (alleenControle) controleerAlles();
    else await publiceerAlles();
  } finally {
    herstel();
  }
})();
