/**
 * Test de omzetting van het endpoint-antwoord tegen een echt antwoord.
 *
 * Draaien — bewust niet via een npm-script: het "scripts"-blok in package.json
 * telt mee in de vingerafdruk van expo-updates, en een regel erbij betekent dat
 * geen enkele geïnstalleerde app je updates nog accepteert.
 *
 *   npx tsc --project scripts/tsconfig.endpoint.json \
 *     && node .test-build/scripts/test-endpoint.js https://snackspert.nl/wp-json/snackspert/v1/app
 *
 * Een opgeslagen antwoord kan ook:
 *
 *   npx tsc --project scripts/tsconfig.endpoint.json \
 *     && node .test-build/scripts/test-endpoint.js ~/Downloads/snackspert-app.json
 */

import { readFileSync } from 'fs';
import { mapAppData, magOpnieuw, fetchAppData } from '../services/snackspert';

let mislukt = 0;

function check(wat: string, werkelijk: unknown, verwacht: unknown) {
  const a = JSON.stringify(werkelijk);
  const b = JSON.stringify(verwacht);
  if (a === b) {
    console.log(`  ok    ${wat}`);
  } else {
    mislukt++;
    console.log(`  FOUT  ${wat}\n          verwacht: ${b}\n          gekregen: ${a}`);
  }
}

function meld(wat: string, waarde: unknown) {
  console.log(`  ·     ${wat}: ${waarde}`);
}

async function haal(bron: string): Promise<unknown> {
  if (/^https?:\/\//.test(bron)) {
    const r = await fetch(bron, { headers: { 'User-Agent': 'Snackspert-app/1.0 (+https://snackspert.nl)' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  return JSON.parse(readFileSync(bron, 'utf8'));
}

async function main(): Promise<number> {
  const bron = process.argv[2];
  if (!bron) {
    console.error('Geef een bestand of een URL mee.\n');
    return 1;
  }

  const ruw = await haal(bron);
  const lijst = Array.isArray(ruw) ? ruw : (ruw as { data?: unknown[] })?.data;
  const data = mapAppData(lijst as never);

  console.log(`\nBron: ${bron}\n`);

  console.log('omvang');
  check('alle restaurants komen door', data.restaurants.length, (lijst as unknown[]).length);
  meld('restaurants', data.restaurants.length);
  meld('categorieën', `${data.categorieen.length} — ${data.categorieen.join(', ')}`);
  meld('diëten', data.dieten.join(', '));

  console.log('\nlabels');
  check('"5 sterren" zit niet bij de categorieën', data.categorieen.includes('5 sterren'), false);
  check('shoarma-doner wordt leesbaar', data.categorieen.includes('Shoarma/döner'), true);
  check('midden-oosters wordt leesbaar', data.categorieen.includes('Midden-Oosters'), true);
  check('diëten met hoofdletter', data.dieten, ['Vega', 'Vegan']);

  const perSlug = new Map(data.restaurants.map(r => [r.slug, r]));

  console.log('\nsteekproef — tegen wat de app zelf toonde');
  const bekend: Array<[string, number, string, string]> = [
    ['carels-cafetaria', 4, 'Amstelveen', 'Nederland'],
    ['de-pizzakeuken', 4.5, 'Amsterdam', 'Nederland'],
    ['broodje-vasum', 4.5, 'Amsterdam', 'Nederland'],
    ['t-fritkotje', 3.5, 'Antwerpen', 'België'],
  ];
  for (const [slug, sterren, stad, land] of bekend) {
    const r = perSlug.get(slug);
    if (!r) {
      mislukt++;
      console.log(`  FOUT  ${slug} ontbreekt`);
      continue;
    }
    check(`${slug} — sterren`, r.sterren, sterren);
    check(`${slug} — stad`, r.stad, stad);
    check(`${slug} — land`, r.land, land);
  }

  console.log('\nvolledigheid');
  const zonderNaam = data.restaurants.filter(r => !r.naam).length;
  const zonderPagina = data.restaurants.filter(r => !r.paginaUrl).length;
  const zonderCoord = data.restaurants.filter(r => r.latitude === null).length;
  const zonderCat = data.restaurants.filter(r => r.categorieen.length === 0).length;
  const metTekst = data.restaurants.filter(r => r.tekst).length;
  const dubbeleIds = data.restaurants.length - new Set(data.restaurants.map(r => r.id)).size;

  check('iedereen heeft een naam', zonderNaam, 0);
  check('iedereen heeft een pagina-URL', zonderPagina, 0);
  check('geen dubbele id\'s', dubbeleIds, 0);
  check('geen recensieteksten in het endpoint', metTekst, 0);
  meld('zonder coördinaten (krijgen geen pin)', zonderCoord);
  meld('zonder categorie', zonderCat);
  meld('met sterren', data.restaurants.filter(r => r.sterren > 0).length);

  console.log('\nopnieuw proberen of niet');
  // Dit bepaalt of de app bij een hapering terugvalt op de oude route, en die
  // doet honderden aanvragen bij de site. Te snel opgeven is dus duur.
  check('time-out: wel opnieuw', magOpnieuw(null), true);
  check('503 serverfout: wel opnieuw', magOpnieuw(503), true);
  check('504 gateway timeout: wel opnieuw', magOpnieuw(504), true);
  check('403 geblokkeerd: niet opnieuw', magOpnieuw(403), false);
  check('404 bestaat niet: niet opnieuw', magOpnieuw(404), false);
  check('429 te druk: niet opnieuw', magOpnieuw(429), false);
  check('200: niet opnieuw', magOpnieuw(200), false);

  console.log('\nsortering op datum');
  const metDatum = data.restaurants.filter(r => r.datum).length;
  if (metDatum === 0) {
    meld('geen datums — de lijst sorteert op naam (knop heet "A–Z")', metDatum);
  } else {
    meld('met datum', metDatum);
    meld('zonder datum (zakken naar onderen)', data.restaurants.length - metDatum);
    const gesorteerd = [...data.restaurants].sort((a, b) =>
      (b.datum ?? '').localeCompare(a.datum ?? '')
    );
    console.log(`  ·     nieuwste: ${gesorteerd[0].naam} (${gesorteerd[0].datum})`);
    check(
      'nieuwste staat bovenaan',
      (gesorteerd[0].datum ?? '') >= (gesorteerd[gesorteerd.length - 1].datum ?? ''),
      true
    );
  }

  console.log(mislukt === 0 ? '\nAlles goed.\n' : `\n${mislukt} test(s) mislukt.\n`);
  return mislukt === 0 ? 0 : 1;
}

/**
 * De voorwaardelijke aanvraag, tegen de echte site.
 *
 * Alleen zonder bestandsargument: dit kan niet uit een kopie worden nagespeeld,
 * want het gaat juist om wat de server antwoordt.
 */
async function test304(): Promise<number> {
  console.log('\nvoorwaardelijk opvragen (tegen de echte site)');
  const eerste = await fetchAppData();
  if (eerste.ongewijzigd) {
    console.log('  FOUT  een aanvraag zonder moment hoort de volledige lijst te geven');
    return 1;
  }
  console.log(`  ok    volledige lijst: ${eerste.data.restaurants.length} zaken`);

  if (!eerste.gewijzigdOp) {
    console.log('  LET OP: de site stuurt geen Last-Modified meer. Dan vervalt de winst,');
    console.log('          maar de app blijft gewoon werken.');
    return 0;
  }
  console.log(`  ok    de site stuurt een moment mee: ${eerste.gewijzigdOp}`);

  const tweede = await fetchAppData(eerste.gewijzigdOp);
  if (!tweede.ongewijzigd) {
    console.log('  FOUT  hetzelfde moment hoort 304 op te leveren, geen volledige lijst');
    return 1;
  }
  console.log('  ok    hetzelfde moment -> ongewijzigd, geen overdracht');

  const derde = await fetchAppData('Mon, 01 Jan 2024 00:00:00 GMT');
  if (derde.ongewijzigd) {
    console.log('  FOUT  een oud moment hoort de volledige lijst te geven');
    return 1;
  }
  console.log('  ok    een oud moment -> toch de volledige lijst');
  return 0;
}

// Zonder bestandsargument doen we alleen de proef op de echte site; met een
// bestand draaien we de omzetting op die kopie.
const alleenLive = !process.argv[2];

(alleenLive ? test304() : main()).then(
  code => process.exit(code),
  e => {
    console.error('\nFout:', e instanceof Error ? e.message : e);
    process.exit(1);
  }
);
