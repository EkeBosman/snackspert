/**
 * Test het groeperen van kaartpins, tegen de echte coördinaten.
 *
 * De belangrijkste test staat onder "stabiliteit bij schuiven". Daar ging het
 * mis: de vakken werden uit het zichtbare gebied berekend, dus elke beweging
 * gaf elke marker een nieuwe sleutel. React brak ze dan allemaal af en bouwde
 * ze opnieuw op, en de laag waarmee React Native de markers beheert liep daar
 * op stuk (NSRangeException in RCTLegacyViewManagerInteropComponentView).
 *
 * Draaien:
 *   npx tsc --project scripts/tsconfig.clusters.json \
 *     && node .test-build/scripts/test-clusters.js <pad-naar-endpoint.json>
 */

import { readFileSync } from 'fs';
import { groepeer, gebiedOm, vakMaat, Gebied } from '../utils/clusters';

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

const NEDERLAND: Gebied = {
  latitude: 52.15,
  longitude: 5.3,
  latitudeDelta: 3.2,
  longitudeDelta: 3.6,
};

const RANDSTAD: Gebied = {
  latitude: 52.2,
  longitude: 4.8,
  latitudeDelta: 0.6,
  longitudeDelta: 0.6,
};

const AMSTERDAM: Gebied = {
  latitude: 52.3702,
  longitude: 4.8952,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};

const NERGENS: Gebied = {
  latitude: 30,
  longitude: -40,
  latitudeDelta: 1,
  longitudeDelta: 1,
};

const sleutel = (z: Zaak) => z.slug;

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

  console.log(`\nuitgangspunt: ${zaken.length} zaken met coördinaten`);

  // ── De test die er het meest toe doet ──────────────────────────────────
  console.log('\nstabiliteit bij schuiven (hier kwam de crash vandaan)');
  const voor = groepeer(zaken, RANDSTAD, sleutel);
  // Een flinke schuif, maar hetzelfde zoomniveau.
  const na = groepeer(
    zaken,
    { ...RANDSTAD, latitude: RANDSTAD.latitude + 0.05, longitude: RANDSTAD.longitude + 0.05 },
    sleutel
  );

  const sleutelsVoor = new Set(voor.map(g => g.sleutel));
  const gebleven = na.filter(g => sleutelsVoor.has(g.sleutel)).length;
  meld('markers voor het schuiven', voor.length);
  meld('markers erna', na.length);
  meld('daarvan ongewijzigd', gebleven);
  check(
    'het overgrote deel blijft staan',
    gebleven >= Math.min(voor.length, na.length) * 0.8,
    `maar ${gebleven} van ${na.length} bleef`
  );

  // Een cluster dat in beide voorkomt moet exact evenveel leden houden.
  const perSleutelNa = new Map(na.map(g => [g.sleutel, g]));
  const verschoven = voor.filter(g => {
    const anders = perSleutelNa.get(g.sleutel);
    return anders && anders.leden.length !== g.leden.length;
  });
  check(
    'aantallen in de bolletjes veranderen niet van schuiven',
    verschoven.length === 0,
    `${verschoven.length} bolletjes kregen een ander getal`
  );

  // Hetzelfde gebied twee keer moet exact hetzelfde opleveren: geen toeval,
  // geen afhankelijkheid van wat er eerder gevraagd is.
  const nogmaals = groepeer(zaken, RANDSTAD, sleutel);
  check(
    'hetzelfde beeld geeft exact dezelfde markers',
    nogmaals.length === voor.length &&
      nogmaals.every((g, i) => g.sleutel === voor[i].sleutel)
  );

  // ── Hoe vol de kaart oogt ─────────────────────────────────────────────
  console.log('\nhoeveel markers er op de kaart komen');
  for (const [naam, g] of [
    ['heel Nederland', NEDERLAND],
    ['de Randstad', RANDSTAD],
    ['Amsterdam', AMSTERDAM],
  ] as const) {
    const r = groepeer(zaken, g, sleutel);
    const clusters = r.filter(x => x.leden.length > 1);
    const los = r.length - clusters.length;
    meld(
      naam,
      `${r.length} markers (${clusters.length} bolletjes, ${los} losse pins)` +
        (clusters.length ? `, grootste ${Math.max(...clusters.map(c => c.leden.length))}` : '')
    );
    // Geen harde grens meer, wel een bovenkant die we bewaken: boven dit
    // aantal wordt de kaart merkbaar traag, en dan moet het rooster grover.
    check(`${naam}: blijft onder de 250 markers`, r.length < 250, `${r.length} markers`);
  }

  console.log('\nhet minimum werkt');
  const nl = groepeer(zaken, NEDERLAND, sleutel);
  const teKlein = nl.filter(g => g.leden.length > 1 && g.leden.length < 10);
  meld('bolletjes met minder dan 10 zaken', teKlein.length);
  check(
    'geen bolletje met minder dan 10 zaken erin',
    teKlein.length === 0,
    `${teKlein.length} te kleine bolletjes`
  );
  const metHoogMinimum = groepeer(zaken, AMSTERDAM, sleutel, { minimumVoorCluster: 1000 });
  check(
    'een onbereikbaar minimum geeft alleen losse pins',
    metHoogMinimum.every(g => g.leden.length === 1)
  );

  console.log('\ndoorzoomen');
  // Elke roosterwissel is een moment waarop álle markers worden vervangen —
  // het enige gewissel dat niet weg te nemen is. Hoe minder, hoe beter.
  let vorige: number | null = null;
  let wissels = 0;
  for (let d = 0.4; d > 0.002; d *= 0.85) {
    const maat = vakMaat(d, 3);
    if (vorige !== null && maat !== vorige) wissels++;
    vorige = maat;
  }
  meld('roosterwissels van heel Amsterdam tot straatniveau', wissels);
  check('hooguit zes roosterwissels bij doorzoomen', wissels <= 6, `${wissels} wissels`);

  // En het mag nooit gebeuren dat je op een zaak inzoomt en hij verdwijnt.
  const doel = zaken.find(z => z.slug === 't-fritkotje') ?? zaken[0];
  const verdwenen = [0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005].filter(d => {
    const r = groepeer(
      zaken,
      { latitude: doel.latitude, longitude: doel.longitude, latitudeDelta: d, longitudeDelta: d },
      sleutel
    );
    return !r.some(g => g.leden.some(l => l.slug === doel.slug));
  });
  check(
    'inzoomen op een zaak laat hem niet verdwijnen',
    verdwenen.length === 0,
    `weg bij delta ${verdwenen.join(', ')}`
  );

  console.log('\nvakmaat');
  check('vakken worden kleiner bij inzoomen', vakMaat(0.05, 6) < vakMaat(3.2, 6));
  check('dezelfde zoom geeft dezelfde maat', vakMaat(3.2, 6) === vakMaat(3.2, 6));
  check('een rare invoer loopt niet vast', vakMaat(0, 6) > 0);

  console.log('\nrandgevallen');
  check('lege invoer geeft lege uitvoer', groepeer([], NEDERLAND, sleutel).length === 0);
  check('geen pins midden op de oceaan', groepeer(zaken, NERGENS, sleutel).length === 0);
  check(
    'zonder bekend beeld blijft alles staan',
    groepeer(zaken, null, sleutel).length === zaken.length
  );
  check('elke sleutel is uniek', new Set(nl.map(g => g.sleutel)).size === nl.length);
  check('geen lege groepen', nl.every(g => g.leden.length > 0));

  console.log('\ninzoomen op een cluster');
  const clusters = nl.filter(g => g.leden.length > 1);
  if (clusters.length > 0) {
    const grootste = clusters.reduce((a, b) => (b.leden.length > a.leden.length ? b : a));
    meld('grootste cluster', grootste.leden.length);
    const om = gebiedOm(grootste.leden);
    check('een cluster levert een gebied op', om !== null);
    if (om) {
      const naIn = groepeer(zaken, om, sleutel);
      meld('markers na inzoomen', naIn.length);
      check('inzoomen laat het cluster uiteenvallen', naIn.length > 1);
    }
  }
  check('één punt geeft toch een bruikbaar gebied', (gebiedOm([{ latitude: 52.1, longitude: 5.1 }])?.latitudeDelta ?? 0) > 0);
  check('geen punten geeft geen gebied', gebiedOm([]) === null);

  console.log(mislukt === 0 ? '\nAlles goed.\n' : `\n${mislukt} test(s) mislukt.\n`);
  return mislukt === 0 ? 0 : 1;
}

process.exit(main());
