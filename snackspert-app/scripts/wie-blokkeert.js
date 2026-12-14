#!/usr/bin/env node
/**
 * Wie blokkeert de app, en waarop?
 *
 * De site geeft 403 aan de app maar werkt gewoon in een browser. Dit probeert
 * dezelfde pagina met verschillende User-Agents en toont per poging de status,
 * de antwoordheaders en de tekst van het antwoord. Die tekst noemt meestal de
 * boosdoener.
 *
 * Komt één van de varianten er wél doorheen, dan is het in de app op te lossen
 * en kan dat over de lucht.
 *
 * Verandert niets. Gebruik: node scripts/wie-blokkeert.js
 */

const URL_TEST = 'https://snackspert.nl/restaurants/?_per_page=200';

const AGENTEN = {
  'wat de app nu stuurt':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  'actuele iPhone-Safari':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  'Chrome op Android':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  'Chrome op desktop':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'eerlijk over zichzelf':
    'Snackspert-app/1.0 (+https://snackspert.nl)',
  'geen User-Agent meegestuurd': null,
};

const BOEIENDE_HEADERS = [
  'server', 'cf-ray', 'cf-mitigated', 'x-powered-by', 'x-sucuri-id',
  'x-litespeed-cache', 'x-iinfo', 'x-cdn', 'x-request-id', 'via',
  'content-type', 'x-wf-blocked', 'retry-after',
];

async function probeer(label, agent) {
  const headers = {};
  if (agent) headers['User-Agent'] = agent;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(URL_TEST, { headers, signal: ctrl.signal });
    const body = await r.text();

    console.log(`\n── ${label}`);
    console.log(`   status: ${r.status}  ${r.ok ? '✅ komt erdoor' : '❌ geblokkeerd'}  (${body.length} bytes)`);

    const relevant = BOEIENDE_HEADERS
      .map(h => [h, r.headers.get(h)])
      .filter(([, v]) => v);
    if (relevant.length) {
      console.log('   headers:');
      for (const [h, v] of relevant) console.log(`      ${h}: ${v}`);
    }

    if (!r.ok) {
      const tekst = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      console.log(`   antwoord: ${tekst.slice(0, 300) || '(leeg)'}`);
    }
  } catch (e) {
    console.log(`\n── ${label}`);
    console.log(`   fout: ${e.message}`);
  } finally {
    clearTimeout(t);
  }
}

(async () => {
  console.log(`Testadres: ${URL_TEST}`);
  for (const [label, agent] of Object.entries(AGENTEN)) {
    await probeer(label, agent);
    await new Promise(r => setTimeout(r, 400));
  }

  console.log('\n\n═══ WAT DIT BETEKENT\n');
  console.log('   Komt er één doorheen met status 200, dan blokkeert je site op');
  console.log('   User-Agent. Dat is in de app aan te passen en kan over de lucht.');
  console.log('\n   Worden ze allemaal geblokkeerd, dan zit er een botcontrole of');
  console.log('   firewallregel op die alleen een echte browser doorlaat. Dan moet');
  console.log('   het op de site opgelost worden; het antwoord hierboven noemt');
  console.log('   meestal welke partij het is.');
  console.log('\n   Stuur de hele uitvoer terug.');
})().catch(e => {
  console.error('\nFout:', e.message);
  process.exit(1);
});
