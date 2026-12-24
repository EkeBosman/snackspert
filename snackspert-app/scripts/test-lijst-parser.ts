/**
 * Test de parsers in services/lijst.ts tegen echte HTML van snackspert.nl.
 *
 * De fragmenten hieronder zijn letterlijk van de site overgenomen, inclusief de
 * drie adresvormen die erop voorkomen: Nederlands met postcode, Belgisch met
 * land erachter, en Brits met een postcode die achter de plaatsnaam staat.
 *
 * Draaien:  npx tsc --project scripts/tsconfig.test.json && node ../.test-build/scripts/test-lijst-parser.js
 * of simpeler: npm run test:parser
 */

import {
  parseItems,
  parseTotaalAantal,
  parseSlugs,
  parseCoords,
  parseFacetOpties,
  splitsAdres,
} from '../services/lijst';
import { schoonAdres } from '../services/api';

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

/* ── Echte HTML van /restaurants/ ───────────────────────────────── */

const ITEM = (slug: string, titel: string, adres: string, foto: string) => `
<div class="fwpl-row el-1tpnod"><div class="fwpl-col fwpl-col el-k3e19t"><div class="fwpl-item el-oijppf">
<a href="https://snackspert.nl/restaurant/${slug}/" title="${titel}" data-distance="" data-diet="" class="item" data-scroll>
<span class="image"><span class="innerImage" style="background-image:url('${foto}')"></span>
<span class="extraInfo"><span class="distance"> van jou vandaan</span><br/><span class="diet"></span></span></span>
<span class="itemContent"><span class="smallTitle">${titel}</span><span class="address">${adres}</span>
<span class="icon"><i class="icon-arrow-right"></i></span></span></a>
</div></div></div>`;

const PAGINA = `
<html><body>
<div class="facetwp-facet facetwp-facet-category" data-name="category" data-type="fselect"></div>
<div class="facetwp-template">
  <div class="fwpl-layout el-87d7ec">
    <div class="fwpl-result r1">${ITEM(
      't-smikkelhoekje',
      "'t Smikkelhoekje",
      'Meeuwenlaan 185 B, 1021 JC Amsterdam',
      'https://snackspert.nl/wp-content/uploads/2024/08/56679298.jpg'
    )}</div>
    <div class="fwpl-result r2">${ITEM(
      'almost-famous',
      'Almost Famous',
      'UNIT 2, GREAT NORTHERN, Peter St, Manchester M3 4EN, Verenigd Koninkrijk',
      'https://snackspert.nl/wp-content/uploads/2024/08/26952381.jpg'
    )}</div>
    <div class="fwpl-result r3">${ITEM(
      't-fritkotje',
      "'t Fritkotje",
      'Londenstraat 48, 2000 Antwerpen, Belgi&euml;',
      ''
    )}</div>
  </div>
</div>
<div class="facetwp-pager">
  <a class="facetwp-page" href="https://snackspert.nl/restaurants/?_paged=2">2</a>
</div>
<footer><a href="https://snackspert.nl/privacy/">Privacy</a></footer>
<script>
var FWP_JSON = {"prefix":"_","preload_data":{"facets":{"location":"","category":"<select class=\\"facetwp-dropdown\\"><option value=\\"\\">Alle<\\/option><option value=\\"5-sterren\\">5 sterren (146)<\\/option><option value=\\"hamburger\\">Hamburger<\\/option><option value=\\"shoarma-doner\\">Shoarma\\/d&ouml;ner<\\/option><\\/select>","diet":"<div class=\\"facetwp-checkbox\\" data-value=\\"vega\\">vega <span class=\\"facetwp-counter\\">(131)<\\/span><\\/div><div class=\\"facetwp-checkbox\\" data-value=\\"vegan\\">vegan<\\/div>"},"settings":{"pager":{"page":1,"per_page":24,"total_rows":761}}}};
var restaurantLocations = [
  {"title":"'t Smikkelhoekje","permalink":"https://snackspert.nl/restaurant/t-smikkelhoekje/","lat":52.3912,"lng":4.9221},
  {"title":"Almost Famous","permalink":"https://snackspert.nl/restaurant/almost-famous/","lat":53.4781,"lng":-2.2489},
  {"title":"Zonder coords","permalink":"https://snackspert.nl/restaurant/zonder/","lat":null,"lng":null}
];
</script>
</body></html>`;

/* ── Tests ─────────────────────────────────────────────────────── */

console.log('\nschoonAdres — het <br>-adres uit de recensiepagina');
check('<br> wordt een komma',
  schoonAdres('Dorpsstraat 34<br>3749 AD Lage Vuursche'),
  'Dorpsstraat 34, 3749 AD Lage Vuursche');
check('<br /> met spatie en slash ook',
  schoonAdres('Kerkstraat 1<br />1017 GA Amsterdam'),
  'Kerkstraat 1, 1017 GA Amsterdam');
check('<BR> in hoofdletters ook',
  schoonAdres('Markt 7<BR>5611 EA Eindhoven'),
  'Markt 7, 5611 EA Eindhoven');
check('een gewoon adres blijft ongemoeid',
  schoonAdres('Londenstraat 48, 2000 Antwerpen, Belgi\u00eb'),
  'Londenstraat 48, 2000 Antwerpen, Belgi\u00eb');
check('andere opmaak verdwijnt',
  schoonAdres('<span>Julianastraat 17</span><br><b>2405 CG</b> Alphen aan den Rijn'),
  'Julianastraat 17, 2405 CG Alphen aan den Rijn');
check('entiteiten worden leesbaar',
  schoonAdres('Caf&eacute;straat 2<br>1000 AA Amsterdam'),
  'Caf\u00e9straat 2, 1000 AA Amsterdam');
check('dubbele komma\'s worden er niet van',
  schoonAdres('Straat 1,<br>1234 AB Stad'),
  'Straat 1, 1234 AB Stad');
check('leeg blijft leeg', schoonAdres('<br>'), '');
check('stad is er daarna nog uit te halen',
  (schoonAdres('Dorpsstraat 34<br>3749 AD Lage Vuursche').match(/\d{4}\s*[A-Z]{2}\s+(.+?)$/) || [])[1],
  'Lage Vuursche');

console.log('\nsplitsAdres');
check('Nederlands adres', splitsAdres('Meeuwenlaan 185 B, 1021 JC Amsterdam'), {
  stad: 'Amsterdam',
  land: 'Nederland',
});
check('plaats met meerdere woorden', splitsAdres('Julianastraat 17, 2405 CG Alphen aan den Rijn'), {
  stad: 'Alphen aan den Rijn',
  land: 'Nederland',
});
check('Belgisch adres', splitsAdres('Londenstraat 48, 2000 Antwerpen, België'), {
  stad: 'Antwerpen',
  land: 'België',
});
check(
  'Brits adres met postcode achter de plaats',
  splitsAdres('UNIT 2, GREAT NORTHERN, Peter St, Manchester M3 4EN, Verenigd Koninkrijk'),
  { stad: 'Manchester', land: 'Verenigd Koninkrijk' }
);
check('Nederland expliciet vermeld', splitsAdres('Kerkstraat 1, 1017 GA Amsterdam, Nederland'), {
  stad: 'Amsterdam',
  land: 'Nederland',
});
check('Duits adres', splitsAdres('Hohe Str. 12, Köln 50667, Duitsland'), {
  stad: 'Keulen',
  land: 'Duitsland',
});
check('alleen een plaats', splitsAdres('Amsterdam'), { stad: 'Amsterdam', land: 'Nederland' });
check('leeg adres', splitsAdres(''), { stad: '', land: '' });

console.log('\nparseItems');
const items = parseItems(PAGINA);
check('aantal items', items.length, 3);
check('eerste slug', items[0]?.slug, 't-smikkelhoekje');
check('naam met apostrof', items[0]?.naam, "'t Smikkelhoekje");
check('adres', items[0]?.adres, 'Meeuwenlaan 185 B, 1021 JC Amsterdam');
check('stad', items[0]?.stad, 'Amsterdam');
check('land', items[0]?.land, 'Nederland');
check('foto', items[0]?.afbeeldingUrl, 'https://snackspert.nl/wp-content/uploads/2024/08/56679298.jpg');
check('paginaUrl', items[0]?.paginaUrl, 'https://snackspert.nl/restaurant/t-smikkelhoekje/');
check('buitenland krijgt het juiste land', items[1]?.land, 'Verenigd Koninkrijk');
check('HTML-entiteit in adres wordt omgezet', items[2]?.land, 'België');
check('item zonder foto blijft leeg', items[2]?.afbeeldingUrl, '');
check(
  'de privacy-link uit de footer komt er niet in',
  items.some(i => i.slug === 'privacy'),
  false
);

console.log('\nparseSlugs');
const slugs = parseSlugs(PAGINA);
check('slugs', slugs, ['t-smikkelhoekje', 'almost-famous', 't-fritkotje']);

console.log('\nparseCoords');
const coords = parseCoords(PAGINA);
check('aantal coordinaten', coords.size, 2);
check('coordinaat', coords.get('t-smikkelhoekje'), { lat: 52.3912, lng: 4.9221 });
check('negatieve lengtegraad', coords.get('almost-famous'), { lat: 53.4781, lng: -2.2489 });
check('null-coordinaten worden overgeslagen', coords.has('zonder'), false);

console.log('\nparseTotaalAantal');
check('totaal uit de pager', parseTotaalAantal(PAGINA), 761);
check('geen pager aanwezig', parseTotaalAantal('<html></html>'), null);

console.log('\nparseFacetOpties');
const cats = parseFacetOpties(PAGINA, 'category');
check(
  'categorieen uit de dropdown',
  cats,
  [
    { slug: '5-sterren', label: '5 sterren' },
    { slug: 'hamburger', label: 'Hamburger' },
    { slug: 'shoarma-doner', label: 'Shoarma/döner' },
  ]
);
const diet = parseFacetOpties(PAGINA, 'diet');
check('dieten uit de aanvinkvakjes', diet, [
  { slug: 'vega', label: 'vega' },
  { slug: 'vegan', label: 'vegan' },
]);

console.log('\nsplitsAdres: adressen die eerder een straat als stad gaven');
for (const [adres, verwacht] of [
  ['Elandsstraat 158 A, Amsterdam', { stad: 'Amsterdam', land: 'Nederland' }],
  ['MasMais Taqueria, Hoofdweg 456, Amsterdam', { stad: 'Amsterdam', land: 'Nederland' }],
  ['Pinasstraat 12, 1034 JW, Amsterdam', { stad: 'Amsterdam', land: 'Nederland' }],
  ['Van Limburg Stirumstraat 69 \u00b7 1051 BA \u00b7 Amsterdam', { stad: 'Amsterdam', land: 'Nederland' }],
  ['Via Carlo de Cesare, 14, 80132 Napoli NA, Itali\u00eb', { stad: 'Napels', land: 'Itali\u00eb' }],
  ['P.za Ventiquattro Maggio, 4, 20123 Milano MI, Itali\u00eb', { stad: 'Milaan', land: 'Itali\u00eb' }],
  ['Landgreven 10, 1300 K\u00f8benhavn K, Denemarken', { stad: 'Kopenhagen', land: 'Denemarken' }],
  ['Calle Hernando Col\u00f3n, 19. 41004 Sevilla, Spanje', { stad: 'Sevilla', land: 'Spanje' }],
] as Array<[string, { stad: string; land: string }]>) {
  check(adres, splitsAdres(adres), verwacht);
}

console.log('\nsplitsAdres: Nederlandse stadsnamen');
for (const [adres, verwacht] of [
  ['Stephansplatz 1, 1010 Wien, Oostenrijk', { stad: 'Wenen', land: 'Oostenrijk' }],
  ['Rue de Rivoli 1, 75001 Paris, Frankrijk', { stad: 'Parijs', land: 'Frankrijk' }],
  ['Landgreven 10, 1300 K\u00f8benhavn K, Denemarken', { stad: 'Kopenhagen', land: 'Denemarken' }],
  ['Via Pignasecca, 17, 80134 Napoli NA, Itali\u00eb', { stad: 'Napels', land: 'Itali\u00eb' }],
  ['Via Santa Radegonda, 16, 20121 Milano MI, Itali\u00eb', { stad: 'Milaan', land: 'Itali\u00eb' }],
  // Namen die in het Nederlands hetzelfde zijn blijven ongemoeid.
  ['Carrer de Mallorca 401, 08013 Barcelona, Spanje', { stad: 'Barcelona', land: 'Spanje' }],
  ['Elandsgracht 1, 1016 TX Amsterdam', { stad: 'Amsterdam', land: 'Nederland' }],
] as Array<[string, { stad: string; land: string }]>) {
  check(adres, splitsAdres(adres), verwacht);
}

console.log('\nsplitsAdres: buitenland');
for (const [adres, verwacht] of [
  ['800 W Randolph St, Chicago, IL 60607, Verenigde Staten', { stad: 'Chicago', land: 'Verenigde Staten' }],
  ['119 W 56th St, New York, NY 10019, Verenigde Staten', { stad: 'New York', land: 'Verenigde Staten' }],
  // Manhattan en Brooklyn zijn stadsdelen van New York, geen eigen steden.
  ['164 Mott St, Manhattan, NY 10013, Verenigde Staten', { stad: 'New York', land: 'Verenigde Staten' }],
  ['123 Bedford Ave, Brooklyn, NY 11211, Verenigde Staten', { stad: 'New York', land: 'Verenigde Staten' }],
  ['Grote Markt 1, 2000 Antwerpen, Belgie', { stad: 'Antwerpen', land: 'Belgie' }],
  ['Via Roma 5, 00100 Rome, Italie', { stad: 'Rome', land: 'Italie' }],
  ['Elandsgracht 1, 1016 TX Amsterdam', { stad: 'Amsterdam', land: 'Nederland' }],
] as Array<[string, { stad: string; land: string }]>) {
  check(adres, splitsAdres(adres), verwacht);
}

console.log(
  mislukt === 0 ? '\nAlles goed.\n' : `\n${mislukt} test(s) mislukt.\n`
);
process.exit(mislukt === 0 ? 0 : 1);
