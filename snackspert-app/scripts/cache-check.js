#!/usr/bin/env node
/**
 * Welke cache draait er op snackspert.nl, en hoe traag is de aanvraag die de
 * app bij een eerste start doet?
 *
 * Meet twee dingen:
 *   1. hoe lang elke aanvraag duurt, en of een tweede keer sneller gaat
 *      (dat is het bewijs dat er iets gecachet wordt)
 *   2. welke headers je server terugstuurt — daar staat in welke cachelaag
 *      ertussen zit
 *
 * Verandert niets. Gebruik: node scripts/cache-check.js
 */

const BASE = 'https://snackspert.nl';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

// Headers die iets zeggen over caching, en wat ze betekenen.
const INTERESSANT = {
  'server': 'webserver',
  'x-powered-by': 'platform',
  'cf-cache-status': 'Cloudflare',
  'cf-ray': 'Cloudflare actief',
  'x-litespeed-cache': 'LiteSpeed Cache',
  'x-litespeed-cache-control': 'LiteSpeed',
  'x-cache': 'cachelaag',
  'x-cache-status': 'cachelaag',
  'x-proxy-cache': 'nginx proxy cache',
  'x-nginx-cache': 'nginx',
  'x-varnish': 'Varnish',
  'age': 'seconden in de cache',
  'cache-control': 'cache-instructie',
  'x-cacheable': 'cachebaar volgens de server',
  'x-sg-cachehit': 'SiteGround',
  'x-hummingbird-cache': 'Hummingbird',
  'x-wp-super-cache': 'WP Super Cache',
  'x-endurance-cache-level': 'Endurance/Bluehost',
};

async function meet(url, label) {
  const start = Date.now();
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    const body = await r.text();
    const duur = Date.now() - start;
    return { ok: r.ok, status: r.status, duur, grootte: body.length, headers: r.headers, label };
  } catch (e) {
    return { ok: false, status: 0, duur: Date.now() - start, fout: e.message, label };
  }
}

function toonHeaders(headers) {
  const gevonden = [];
  for (const [naam, betekenis] of Object.entries(INTERESSANT)) {
    const waarde = headers.get(naam);
    if (waarde) gevonden.push(`      ${naam}: ${waarde}   (${betekenis})`);
  }
  return gevonden.length ? gevonden.join('\n') : '      (geen cache-headers gevonden)';
}

(async () => {
  const proeven = [
    [`${BASE}/restaurants/?_per_page=800`, 'de aanvraag die bij een eerste start misgaat'],
    [`${BASE}/restaurants/?_per_page=200`, 'wat de app nu doet'],
    [`${BASE}/restaurants/`, 'de gewone pagina'],
  ];

  for (const [url, label] of proeven) {
    console.log(`\n═══ ${label}`);
    console.log(`    ${url}`);

    const eerste = await meet(url);
    if (!eerste.ok) {
      console.log(`\n    1e keer: MISLUKT na ${(eerste.duur / 1000).toFixed(1)}s — ${eerste.fout || 'HTTP ' + eerste.status}`);
      continue;
    }
    console.log(`\n    1e keer: ${(eerste.duur / 1000).toFixed(1)}s   ${Math.round(eerste.grootte / 1024)} kB`);

    const tweede = await meet(url);
    if (tweede.ok) {
      const sneller = eerste.duur > 0 ? Math.round((1 - tweede.duur / eerste.duur) * 100) : 0;
      console.log(`    2e keer: ${(tweede.duur / 1000).toFixed(1)}s   ${sneller > 40 ? `✅ ${sneller}% sneller — er wordt gecachet` : '❌ niet merkbaar sneller — geen cache actief'}`);
    }

    console.log('\n    headers:');
    console.log(toonHeaders(eerste.headers));
  }

  console.log('\n\n═══ WAT DIT BETEKENT\n');
  console.log('    Duurt de eerste aanvraag met _per_page=800 meer dan 10 seconden,');
  console.log('    dan is dat precies waar nieuwe gebruikers op stuklopen.');
  console.log('    Is de tweede keer niet sneller, dan wordt er niets gecachet');
  console.log('    en valt daar dus winst te halen.');
  console.log('\n    Stuur deze hele uitvoer terug, dan zeg ik wat je moet instellen.');
})().catch((e) => {
  console.error('\nFout:', e.message);
  process.exit(1);
});
