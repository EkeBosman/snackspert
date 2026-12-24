/**
 * Controleert de foodwalk-generator tegen de echte restaurantlijst.
 *
 * "Variatie" en "op loopafstand" zijn meningen tot je ze meet. Deze test legt
 * ze vast als eisen: elke stap kort genoeg, geen zaak twee keer, en genoeg
 * verschillende keukens om het een wandeling te mogen noemen.
 *
 * Draaien:
 *   npx tsc --project scripts/tsconfig.foodwalk.json
 *   node .test-build/scripts/test-foodwalk.js
 */

import { Restaurant } from '../types';
import { afstandKm } from '../utils/afstand';
import {
  maakFoodwalk,
  aantalKeukens,
  heeftPlek,
  STRAAL_KM,
  STAP_KM,
} from '../utils/foodwalk';

const ruw = require('../assets/restaurants.json') as Array<{
  slug: string;
  titel: string;
  adres?: string;
  lat: string | number;
  lng: string | number;
  sterren: number;
  categorieen: string[];
}>;

const ZAKEN: Restaurant[] = ruw.map((r, i) => ({
  id: i,
  naam: r.titel,
  slug: r.slug,
  adres: r.adres ?? '',
  stad: '',
  land: 'Nederland',
  tekst: '',
  sterren: Number(r.sterren) || 0,
  sterrenTekst: '',
  afbeeldingUrl: '',
  paginaUrl: '',
  categorieen: r.categorieen ?? [],
  dieten: [],
  latitude: Number(r.lat),
  longitude: Number(r.lng),
  datum: null,
}));

let fouten = 0;
let gedaan = 0;

function eis(goed: boolean, wat: string, extra = ''): void {
  gedaan++;
  if (goed) {
    console.log(`  ok    ${wat}`);
  } else {
    fouten++;
    console.log(`  FOUT  ${wat}${extra ? ' — ' + extra : ''}`);
  }
}

/** Voorspelbaar "toeval", zodat een test twee keer hetzelfde doet. */
function vastToeval(zaad: number): () => number {
  let x = zaad;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

// Het drukste punt uit de lijst: daar moet het sowieso lukken.
const metPlek = ZAKEN.filter(heeftPlek);
let druksteStart = metPlek[0];
let meesteBuren = -1;
for (const z of metPlek) {
  const buren = metPlek.filter(
    o => o !== z && afstandKm(z.latitude, z.longitude, o.latitude, o.longitude) <= STRAAL_KM
  ).length;
  if (buren > meesteBuren) {
    meesteBuren = buren;
    druksteStart = z;
  }
}

console.log(`\nlijst: ${ZAKEN.length} zaken, ${metPlek.length} met coordinaten`);
console.log(`drukste punt: ${druksteStart.naam} (${meesteBuren} buren binnen ${STRAAL_KM} km)\n`);

console.log('een wandeling vanaf het drukste punt');
const walk = maakFoodwalk({
  zaken: ZAKEN,
  start: { latitude: druksteStart.latitude, longitude: druksteStart.longitude },
  toeval: vastToeval(1),
});

eis(walk !== null, 'er komt een wandeling uit');

if (walk) {
  eis(walk.haltes.length >= 3, `minstens drie haltes`, `${walk.haltes.length}`);
  eis(walk.haltes.length <= 5, `hoogstens vijf haltes`, `${walk.haltes.length}`);

  const slugs = walk.haltes.map(h => h.zaak.slug);
  eis(new Set(slugs).size === slugs.length, 'geen zaak twee keer');

  const teVer = walk.haltes.slice(1).filter(h => h.vanafVorigeKm > STAP_KM);
  eis(teVer.length === 0, `elke stap hoogstens ${STAP_KM} km`, `${teVer.length} te ver`);

  const vanafStart = walk.haltes.filter(
    h =>
      afstandKm(
        druksteStart.latitude,
        druksteStart.longitude,
        h.zaak.latitude,
        h.zaak.longitude
      ) > STRAAL_KM
  );
  eis(vanafStart.length === 0, `alle haltes binnen ${STRAAL_KM} km van het start`);

  eis(aantalKeukens(walk) >= 3, 'minstens drie verschillende keukens', `${aantalKeukens(walk)}`);
  eis(walk.loopMinuten > 0 && walk.loopMinuten < 90, 'looptijd is geloofwaardig', `${walk.loopMinuten} min`);

  console.log('\n  de route:');
  walk.haltes.forEach((h, i) => {
    const stap = i === 0 ? 'start' : `${Math.round(h.vanafVorigeKm * 1000)} m`;
    console.log(`    ${i + 1}. ${h.zaak.naam} (${h.zaak.categorieen.join(', ') || 'geen keuken'}) — ${stap}`);
  });
  console.log(`    samen ${walk.totaalKm.toFixed(1)} km, ongeveer ${walk.loopMinuten} minuten lopen`);
}

console.log('\nhetzelfde toeval geeft dezelfde wandeling');
const a = maakFoodwalk({
  zaken: ZAKEN,
  start: { latitude: druksteStart.latitude, longitude: druksteStart.longitude },
  toeval: vastToeval(7),
});
const b = maakFoodwalk({
  zaken: ZAKEN,
  start: { latitude: druksteStart.latitude, longitude: druksteStart.longitude },
  toeval: vastToeval(7),
});
eis(
  JSON.stringify(a?.haltes.map(h => h.zaak.slug)) ===
    JSON.stringify(b?.haltes.map(h => h.zaak.slug)),
  'twee keer hetzelfde zaad geeft dezelfde route'
);

console.log('\nander toeval geeft een andere wandeling');
const routes = new Set<string>();
for (let i = 0; i < 20; i++) {
  const w = maakFoodwalk({
    zaken: ZAKEN,
    start: { latitude: druksteStart.latitude, longitude: druksteStart.longitude },
    toeval: vastToeval(i + 1),
  });
  if (w) routes.add(w.haltes.map(h => h.zaak.slug).join('>'));
}
eis(routes.size >= 5, 'twintig pogingen geven minstens vijf verschillende routes', `${routes.size}`);

console.log('\nmidden in de Noordzee valt niets te wandelen');
const zee = maakFoodwalk({
  zaken: ZAKEN,
  start: { latitude: 54.5, longitude: 3.5 },
  toeval: vastToeval(1),
});
eis(zee === null, 'geen zaken in de buurt -> null, geen halve route');

console.log('\nhoe vaak lukt het door het hele land?');
let gelukt = 0;
let keukens = 0;
let km = 0;
for (const z of metPlek) {
  const w = maakFoodwalk({
    zaken: ZAKEN,
    start: { latitude: z.latitude, longitude: z.longitude },
    toeval: vastToeval(z.id + 1),
  });
  if (w) {
    gelukt++;
    keukens += aantalKeukens(w);
    km += w.totaalKm;
  }
}
const deel = Math.round((gelukt / metPlek.length) * 100);
console.log(`  vanaf ${gelukt} van de ${metPlek.length} zaken (${deel}%) komt er een wandeling uit`);
console.log(`  gemiddeld ${(keukens / gelukt).toFixed(1)} keukens en ${(km / gelukt).toFixed(1)} km`);
eis(deel >= 30, 'vanaf minstens drie op de tien zaken lukt het', `${deel}%`);
eis(keukens / gelukt >= 3, 'gemiddeld minstens drie keukens', (keukens / gelukt).toFixed(1));

console.log(
  fouten === 0
    ? `\nAlles goed (${gedaan} controles).\n`
    : `\n${fouten} van de ${gedaan} controles mislukt.\n`
);
process.exit(fouten === 0 ? 0 : 1);
