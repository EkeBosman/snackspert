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
import { mapAppData } from '../services/snackspert';
import {
  maakFoodwalk,
  maakFoodwalkPoging,
  aantalKeukens,
  heeftPlek,
  STRAAL_KM,
  STAP_KM,
  MAX_KM,
  kaartGebied,
  ligtInGebied,
} from '../utils/foodwalk';

// Dezelfde omzetting als de app gebruikt. Eerst bouwde deze test de gegevens
// zelf om, en week daarbij op twee punten af: de stad bleef leeg en
// coordinaten van 0,0 kwamen er gewoon doorheen. Daardoor sloegen de
// stadstests stilletjes over en landde het middelpunt van Amsterdam in de
// Golf van Guinee. Een test die zijn eigen werkelijkheid bouwt, test niets.
const ruw = require('../assets/restaurants.json');
const ZAKEN: Restaurant[] = mapAppData(ruw).restaurants;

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

console.log('\nsteden met weinig zaken, ver uit elkaar');
// Het scherm start vanaf het middelpunt van een stad; hier net zo.
function middelpunt(stad: string) {
  const inStad = metPlek.filter(r => r.stad === stad);
  if (inStad.length === 0) return null;
  return {
    aantal: inStad.length,
    latitude: inStad.reduce((t, r) => t + r.latitude, 0) / inStad.length,
    longitude: inStad.reduce((t, r) => t + r.longitude, 0) / inStad.length,
  };
}

for (const stad of ['Antwerpen', 'New York', 'Wenen']) {
  const mp = middelpunt(stad);
  // Niet overslaan: een stad die verdwijnt omdat hij anders gespeld wordt, is
  // precies het soort stilte waardoor deze tests eerder niets controleerden.
  eis(mp !== null, `${stad} staat in de lijst`);
  if (!mp) continue;
  const w = maakFoodwalk({ zaken: ZAKEN, start: mp, toeval: vastToeval(3) });
  eis(w !== null, `${stad} (${mp.aantal} zaken) levert een wandeling`);
  if (w) {
    console.log(
      `        ${w.haltes.length} haltes, ${w.totaalKm.toFixed(1)} km, ${w.loopMinuten} min`
    );
    eis(w.loopMinuten <= 75, `${stad} blijft rond het uur`, `${w.loopMinuten} min`);
  }

  // De krappe eerste trede alleen gaf hier niets; dat is juist waarom we
  // uitlopen. Lukt dat opeens wel, dan is de lijst gegroeid en mag deze test weg.
  const krap = maakFoodwalkPoging({
    zaken: ZAKEN,
    start: mp,
    straalKm: STRAAL_KM,
    stapKm: STAP_KM,
    toeval: vastToeval(3),
  });
  console.log(`        met alleen ${STRAAL_KM} km: ${krap ? 'lukt ook' : 'lukt niet — uitlopen was nodig'}`);
}

console.log('\nde grens van een uur');
let teLang = 0;
let langsteKm = 0;
for (const z of metPlek) {
  const w = maakFoodwalk({
    zaken: ZAKEN,
    start: { latitude: z.latitude, longitude: z.longitude },
    toeval: vastToeval(z.id + 1),
  });
  if (!w) continue;
  langsteKm = Math.max(langsteKm, w.totaalKm);
  // Boven de grens mag alleen als hij anders onder de drie haltes zou komen.
  if (w.totaalKm > MAX_KM && w.haltes.length > 3) teLang++;
}
console.log(`  langste wandeling: ${langsteKm.toFixed(1)} km`);
eis(teLang === 0, `geen wandeling van meer dan ${MAX_KM} km met meer dan drie haltes`, `${teLang}`);

console.log('\nAmsterdam blijft gewoon dichtbij');
const amsterdam = middelpunt('Amsterdam');
if (amsterdam) {
  const w = maakFoodwalk({ zaken: ZAKEN, start: amsterdam, toeval: vastToeval(5) });
  eis(w !== null && w.totaalKm <= 2, 'in Amsterdam nog steeds een kort rondje', w ? `${w.totaalKm.toFixed(1)} km` : 'geen');
}

console.log('\nhet kaartbeeld: past de hele route erin?');
// Het kaartvak in de app: schermbreedte min de marges, 220 hoog. Een paar
// gangbare telefoons, want de verhouding is nu juist waar het om draait.
const VAKKEN = [
  { naam: 'iPhone SE   (343 x 220)', breedte: 343, hoogte: 220 },
  { naam: 'iPhone 15   (361 x 220)', breedte: 361, hoogte: 220 },
  { naam: 'iPad mini   (712 x 220)', breedte: 712, hoogte: 220 },
  { naam: 'smal vak    (200 x 300)', breedte: 200, hoogte: 300 },
];

for (const vak of VAKKEN) {
  let buitenBeeld = 0;
  let gekeken = 0;
  for (const z of metPlek) {
    const w = maakFoodwalk({
      zaken: ZAKEN,
      start: { latitude: z.latitude, longitude: z.longitude },
      toeval: vastToeval(z.id + 1),
    });
    if (!w) continue;
    gekeken++;
    const punten = w.haltes.map(h => ({
      latitude: h.zaak.latitude,
      longitude: h.zaak.longitude,
    }));
    const gebied = kaartGebied(punten, vak);
    if (punten.some(pt => !ligtInGebied(pt, gebied))) buitenBeeld++;
  }
  eis(buitenBeeld === 0, `${vak.naam}: alle haltes in beeld`, `${buitenBeeld} van ${gekeken} routes niet`);
}

// De verhouding van het beeld moet die van het vak volgen, anders rekt de
// kaart hem zelf op en valt er alsnog iets buiten.
{
  const vak = { breedte: 361, hoogte: 220 };
  const gebied = kaartGebied(
    [
      { latitude: 52.36, longitude: 4.88 },
      { latitude: 52.37, longitude: 4.89 },
    ],
    vak
  );
  const cos = Math.cos((gebied.latitude * Math.PI) / 180);
  const opScherm = (gebied.longitudeDelta * cos) / gebied.latitudeDelta;
  const doel = vak.breedte / vak.hoogte;
  eis(
    Math.abs(opScherm - doel) < 0.01,
    'de verhouding van het beeld volgt die van het vak',
    `${opScherm.toFixed(3)} tegen ${doel.toFixed(3)}`
  );
}

// Eén zaak mag niet tot in de stoeptegels ingezoomd worden.
{
  const gebied = kaartGebied([{ latitude: 52.36, longitude: 4.88 }], { breedte: 361, hoogte: 220 });
  eis(gebied.latitudeDelta >= 0.004, 'bij samenvallende punten blijft er zicht over', `${gebied.latitudeDelta}`);
}

console.log('\ndrie, vier of vijf zaken');
const drukke = { latitude: druksteStart.latitude, longitude: druksteStart.longitude };
for (const gevraagd of [3, 4, 5]) {
  const w = maakFoodwalk({ zaken: ZAKEN, start: drukke, aantal: gevraagd, toeval: vastToeval(9) });
  eis(
    w !== null && w.haltes.length === gevraagd,
    `${gevraagd} gevraagd, ${gevraagd} gekregen`,
    w ? `${w.haltes.length}` : 'geen route'
  );
}

// Minder zaken hoort ook korter te lopen.
{
  const kort = maakFoodwalk({ zaken: ZAKEN, start: drukke, aantal: 3, toeval: vastToeval(9) });
  const lang = maakFoodwalk({ zaken: ZAKEN, start: drukke, aantal: 5, toeval: vastToeval(9) });
  eis(
    kort !== null && lang !== null && kort.totaalKm <= lang.totaalKm,
    'drie zaken lopen niet verder dan vijf',
    kort && lang ? `${kort.totaalKm.toFixed(1)} tegen ${lang.totaalKm.toFixed(1)} km` : 'geen route'
  );
}

console.log('\nliever minder haltes dan helemaal niets');
for (const stad of ['Gent', 'Napels', 'Haarlem', 'Milaan']) {
  const mp2 = middelpunt(stad);
  eis(mp2 !== null, `${stad} staat in de lijst`);
  if (!mp2) continue;
  const w = maakFoodwalk({ zaken: ZAKEN, start: mp2, aantal: 5, toeval: vastToeval(11) });
  eis(w !== null, `${stad}: vijf gevraagd levert nog steeds een wandeling`);
  if (w) {
    console.log(`        ${w.haltes.length} haltes, ${w.totaalKm.toFixed(1)} km, ${w.loopMinuten} min`);
    eis(w.loopMinuten <= 75, `${stad} blijft wandelbaar`, `${w.loopMinuten} min`);
  }
}

// Nergens mag een hogere vraag een slechter antwoord geven dan een lagere.
{
  let slechter = 0;
  for (const z of metPlek) {
    const start = { latitude: z.latitude, longitude: z.longitude };
    const drie = maakFoodwalk({ zaken: ZAKEN, start, aantal: 3, toeval: vastToeval(11) });
    const vijf = maakFoodwalk({ zaken: ZAKEN, start, aantal: 5, toeval: vastToeval(11) });
    if (drie && !vijf) slechter++;
  }
  eis(slechter === 0, 'om vijf vragen levert nooit niets waar drie wel lukt', `${slechter}`);
}

console.log('\nhet stedenmenu');
// Dezelfde regel als het scherm: minstens drie eigen zaken, en er moet echt
// een wandeling uit komen.
const MINIMUM = 3;
const kandidaten = new Map<string, { lats: number[]; lngs: number[] }>();
for (const r of metPlek) {
  if (!r.stad) continue;
  const h = kandidaten.get(r.stad) ?? { lats: [], lngs: [] };
  h.lats.push(r.latitude);
  h.lngs.push(r.longitude);
  kandidaten.set(r.stad, h);
}
const mediaanVan = (a: number[]) => {
  const o = [...a].sort((x, y) => x - y);
  const m = Math.floor(o.length / 2);
  return o.length % 2 === 0 ? (o[m - 1] + o[m]) / 2 : o[m];
};
const menu = [...kandidaten.entries()]
  .filter(([, v]) => v.lats.length >= MINIMUM)
  .map(([naam, v]) => ({
    naam,
    aantal: v.lats.length,
    latitude: mediaanVan(v.lats),
    longitude: mediaanVan(v.lngs),
  }))
  .filter(
    stad =>
      maakFoodwalk({
        zaken: ZAKEN,
        start: { latitude: stad.latitude, longitude: stad.longitude },
        aantal: MINIMUM,
        toeval: vastToeval(11),
      }) !== null
  );

console.log(`  ${menu.length} steden: ${menu.map(s => s.naam).join(', ')}`);
eis(menu.length >= 25, 'ruim meer steden dan de acht-drempel gaf', `${menu.length}`);

for (const moet of ['Groningen', 'Nijmegen', 'Breda', "'s-Hertogenbosch", 'Haarlem', 'Eindhoven']) {
  eis(menu.some(s => s.naam === moet), `${moet} staat in het menu`);
}

// Een straat of postcode in het menu betekent dat de adresontleder stukging.
const raar = menu.filter(s => /\d/.test(s.naam) || s.naam.length < 2);
eis(raar.length === 0, 'geen straatnamen of postcodes tussen de steden', raar.map(s => s.naam).join(', '));

console.log(
  fouten === 0
    ? `\nAlles goed (${gedaan} controles).\n`
    : `\n${fouten} van de ${gedaan} controles mislukt.\n`
);
process.exit(fouten === 0 ? 0 : 1);
