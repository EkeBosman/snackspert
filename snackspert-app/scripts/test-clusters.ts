/**
 * Test het groeperen van kaartpins, tegen de echte coördinaten.
 *
 * Draaien — bewust niet via een npm-script: het "scripts"-blok in package.json
 * telt mee in de vingerafdruk van expo-updates.
 *
 *   npx tsc --project scripts/tsconfig.clusters.json \
 *     && node .test-build/scripts/test-clusters.js <pad-naar-endpoint.json>
 */

import { readFileSync } from 'fs';
import { groepeer, gebiedOm, Gebied } from '../utils/clusters';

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

interface Zaak {
  slug: string;
  titel: string;
  latitude: number;
  longitude: number;
}

/** Heel Nederland in beeld. */
const NEDERLAND: Gebied = {
  latitude: 52.15,
  longitude: 5.3,
  latitudeDelta: 3.2,
  longitudeDelta: 3.6,
};

/** Ingezoomd op het centrum van Amsterdam. */
const AMSTERDAM: Gebied = {
  latitude: 52.3702,
  longitude: 4.8952,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};

/** Midden op de Atlantische Oceaan: hier staat niets. */
const NERGENS: Gebied = {
  latitude: 30,
  longitude: -40,
  latitudeDelta: 1,
  longitudeDelta: 1,
};

function main(): number {
  const pad = process.argv[2];
  if (!pad) {
    console.error('Geef het bestand met het endpoint-antwoord mee.');
    return 1;
  }

  const ruw = JSON.parse(readFileSync(pad, 'utf8')) as Array<{
    slug: string;
    titel: string;
    lat: number;
    lng: number;
  }>;

  const zaken: Zaak[] = ruw
    .filter(r => typeof r.lat === 'number' && r.lat !== 0)
    .map(r => ({ slug: r.slug, titel: r.titel, latitude: r.lat, longitude: r.lng }));

  const sleutel = (z: Zaak) => z.slug;

  console.log(`\nuitgangspunt: ${zaken.length} zaken met coördinaten`);

  console.log('\nheel Nederland in beeld');
  const nl = groepeer(zaken, NEDERLAND, sleutel);
  const nlLeden = nl.reduce((n, g) => n + g.leden.length, 0);
  meld('pins op de kaart', nl.length);
  meld('waarvan clusters', nl.filter(g => g.leden.length > 1).length);
  meld('grootste cluster', Math.max(...nl.map(g => g.leden.length)));
  check('veel minder pins dan zaken', nl.length < zaken.length / 3,
    `${nl.length} pins voor ${zaken.length} zaken`);
  check('geen zaak raakt zoek', nlLeden > 0 && nl.every(g => g.leden.length > 0));
  check('elke sleutel is uniek', new Set(nl.map(g => g.sleutel)).size === nl.length);

  console.log('\ningezoomd op Amsterdam');
  const ams = groepeer(zaken, AMSTERDAM, sleutel);
  meld('pins op de kaart', ams.length);
  meld('losse zaken', ams.filter(g => g.leden.length === 1).length);
  check('alleen wat in de buurt ligt', ams.length < 150, `${ams.length} pins`);
  check(
    'niets van ver buiten beeld',
    ams.every(g => Math.abs(g.latitude - AMSTERDAM.latitude) < 1)
  );

  console.log('\nleeg gebied');
  const niets = groepeer(zaken, NERGENS, sleutel);
  check('geen pins midden op de oceaan', niets.length === 0, `${niets.length} pins`);

  console.log('\nrandgevallen');
  check('lege invoer geeft lege uitvoer', groepeer([], NEDERLAND, sleutel).length === 0);
  check(
    'zonder bekend beeld blijft alles staan',
    groepeer(zaken, null, sleutel).length === zaken.length
  );
  const weinig = zaken.slice(0, 5);
  check(
    'weinig zaken worden niet geclusterd',
    groepeer(weinig, null, sleutel).every(g => g.leden.length === 1)
  );

  console.log('\ninzoomen op een cluster');
  const grootste = nl.reduce((a, b) => (b.leden.length > a.leden.length ? b : a));
  const om = gebiedOm(grootste.leden);
  check('een cluster levert een gebied op', om !== null);
  if (om) {
    meld('leden', grootste.leden.length);
    meld('hoogte van het gebied', om.latitudeDelta.toFixed(4));
    check('het gebied is kleiner dan het hele land', om.latitudeDelta < NEDERLAND.latitudeDelta);
    check('het gebied heeft altijd maat', om.latitudeDelta > 0 && om.longitudeDelta > 0);
    const naIn = groepeer(zaken, om, sleutel);
    meld('pins na inzoomen', naIn.length);
    check('inzoomen laat het cluster uiteenvallen', naIn.length > 1);
  }
  const een = gebiedOm([{ latitude: 52.1, longitude: 5.1 }]);
  check('één punt geeft toch een bruikbaar gebied', !!een && een.latitudeDelta > 0);
  check('geen punten geeft geen gebied', gebiedOm([]) === null);

  console.log(mislukt === 0 ? '\nAlles goed.\n' : `\n${mislukt} test(s) mislukt.\n`);
  return mislukt === 0 ? 0 : 1;
}

process.exit(main());
