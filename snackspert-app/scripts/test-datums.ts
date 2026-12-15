/**
 * Test het ophalen van de toevoegdatums tegen de echte site.
 *
 * Draaien — bewust niet via een npm-script: het "scripts"-blok in package.json
 * telt mee in de vingerafdruk van expo-updates, en een regel erbij betekent dat
 * geen enkele geïnstalleerde app je updates nog accepteert.
 *
 *   npx tsc --project scripts/tsconfig.datums.json \
 *     && node .test-build/scripts/test-datums.js
 */

import { fetchDatums } from '../services/snackspert';

let mislukt = 0;

function check(wat: string, goed: boolean, uitleg = '') {
  if (goed) {
    console.log(`  ok    ${wat}`);
  } else {
    mislukt++;
    console.log(`  FOUT  ${wat}${uitleg ? '\n          ' + uitleg : ''}`);
  }
}

function meld(wat: string, waarde: unknown) {
  console.log(`  ·     ${wat}: ${waarde}`);
}

async function main(): Promise<number> {
  console.log('\néén pagina (zoals bij het bijwerken)');
  const begonnen = Date.now();
  const eerste = await fetchDatums(1);
  meld('opgehaald', eerste.size);
  meld('duur', `${Date.now() - begonnen} ms`);
  check('precies één volle pagina', eerste.size === 100, `kreeg ${eerste.size}`);

  const datums = [...eerste.values()];
  check(
    'nieuwste eerst',
    datums.every((d, i) => i === 0 || datums[i - 1] >= d)
  );
  check(
    'allemaal een leesbare datum',
    datums.every(d => !Number.isNaN(Date.parse(d)))
  );
  meld('nieuwste', `${[...eerste.keys()][0]} (${datums[0]})`);

  console.log('\nalles (zoals bij de eerste keer)');
  const begonnen2 = Date.now();
  const alles = await fetchDatums(15);
  meld('opgehaald', alles.size);
  meld('duur', `${Date.now() - begonnen2} ms`);
  check('meer dan 700 restaurants', alles.size > 700, `kreeg ${alles.size}`);
  check('stopt uit zichzelf, zonder 15 pagina\'s af te gaan', alles.size < 1500);
  check(
    'de nieuwste pagina zit er ook in',
    [...eerste.keys()].every(s => alles.has(s))
  );

  console.log('\nbestand tegen storing');
  // Een onbereikbare host moet een lege lijst geven, geen uitzondering: de app
  // sorteert dan gewoon op naam.
  const kapot = await fetchDatums(1, AbortSignal.abort());
  check('afgebroken aanvraag geeft een lege lijst', kapot.size === 0);

  console.log(mislukt === 0 ? '\nAlles goed.\n' : `\n${mislukt} test(s) mislukt.\n`);
  return mislukt === 0 ? 0 : 1;
}

main().then(
  code => process.exit(code),
  e => {
    console.error('\nFout:', e instanceof Error ? e.message : e);
    process.exit(1);
  }
);
