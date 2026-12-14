#!/usr/bin/env node
/**
 * Hoeveel zaken heb je getest per provincie en per stad?
 *
 * Een regionale krant plaatst zelden een landelijk persbericht, maar bijna
 * altijd een lokaal getal. "47 zaken in Twente getest" is een artikel; "750 in
 * Nederland" is dat niet. Met deze telling kun je per redactie de openingszin
 * aanpassen.
 *
 * Verandert niets. Schrijft regio-telling.csv.
 *
 * Gebruik: node scripts/regio-telling.js
 */

const fs = require('fs');
const path = require('path');

const BASE = 'https://snackspert.nl';
const PER_PAGINA = 200;
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/* ───────────────────────── gereedschap ───────────────────────── */

async function haal(url, timeout = 30000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function metPool(taken, max) {
  const uit = new Array(taken.length);
  let volgende = 0;
  const worker = async () => {
    while (true) {
      const i = volgende++;
      if (i >= taken.length) return;
      uit[i] = await taken[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(max, taken.length) }, worker));
  return uit;
}

const ENTITEITEN = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'",
  '&#8217;': '’', '&#8216;': '‘', '&#8211;': '–', '&#8212;': '—',
  '&euml;': 'ë', '&eacute;': 'é', '&egrave;': 'è', '&ouml;': 'ö', '&uuml;': 'ü',
  '&auml;': 'ä', '&iuml;': 'ï', '&ccedil;': 'ç', '&oacute;': 'ó', '&nbsp;': ' ',
};
const decode = (s) =>
  String(s).replace(/&[a-z#0-9]+;/gi, (m) => ENTITEITEN[m.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ').trim();

/* ───────────────────────── de lijst ───────────────────────── */

function resultaatBlok(html) {
  const start = html.indexOf('facetwp-template');
  if (start < 0) return html;
  const vanaf = html.indexOf('>', start);
  const einde = ['facetwp-pager', 'facetwp-facet', '<footer']
    .map((m) => html.indexOf(m, vanaf))
    .filter((i) => i > vanaf)
    .reduce((a, b) => Math.min(a, b), html.length);
  return html.slice(vanaf + 1, einde);
}

function parseItems(html) {
  const blok = resultaatBlok(html);
  const uit = [];
  const re = /<a\s[^>]*href="https?:\/\/snackspert\.nl\/restaurant\/([^/"]+)\/?"([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(blok)) !== null) {
    const [, slug, attributen, binnen] = m;
    const titel = attributen.match(/title="([^"]*)"/)?.[1] ?? '';
    const naam = binnen.match(/class="smallTitle"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? titel;
    const adres = binnen.match(/class="address"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '';
    uit.push({
      slug,
      naam: decode(String(naam).replace(/<[^>]*>/g, '')),
      adres: decode(String(adres).replace(/<[^>]*>/g, ' ')),
    });
  }
  return uit;
}

function totaalAantal(html) {
  const i = html.indexOf('FWP_JSON');
  const m = (i < 0 ? html : html.slice(i)).match(/"total_rows"\s*:\s*(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

/** Nederlands adres? Dan eindigt het op "<postcode> <plaats>". */
function ontleedAdres(adres) {
  const delen = adres.split(',').map((d) => d.trim()).filter(Boolean);
  const laatste = delen[delen.length - 1] || '';

  const nl = laatste.match(/^(\d{4})\s*([A-Z]{2})\s+(.+)$/);
  if (nl) return { nederland: true, postcode: `${nl[1]} ${nl[2]}`, stad: nl[3].trim() };

  if (/^nederland$/i.test(laatste)) {
    const vorige = delen[delen.length - 2] || '';
    const pc = vorige.match(/^(\d{4})\s*([A-Z]{2})?\s*(.*)$/);
    return {
      nederland: true,
      postcode: pc?.[1] ? `${pc[1]} ${pc[2] ?? ''}`.trim() : '',
      stad: (pc?.[3] || vorige).trim(),
    };
  }

  return { nederland: false, postcode: '', stad: laatste };
}

/* ───────────────────────── de provincie ───────────────────────── */

const PDOK = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';
const cache = new Map();

async function zoekProvincie(postcode, stad) {
  const sleutel = postcode.slice(0, 4) || stad.toLowerCase();
  if (cache.has(sleutel)) return cache.get(sleutel);

  const pogingen = [];
  if (postcode) pogingen.push(`q=${encodeURIComponent(postcode)}&fq=type:postcode`);
  if (stad) pogingen.push(`q=${encodeURIComponent(stad)}&fq=type:woonplaats`);

  let provincie = '';
  for (const vraag of pogingen) {
    try {
      const ruw = await haal(`${PDOK}?${vraag}&fl=provincienaam&rows=1`, 12000);
      provincie = JSON.parse(ruw)?.response?.docs?.[0]?.provincienaam || '';
      if (provincie) break;
    } catch {}
  }

  cache.set(sleutel, provincie);
  return provincie;
}

/* ───────────────────────── hoofdprogramma ───────────────────────── */

(async () => {
  console.log('Restaurants ophalen ...');
  const url = (p) => `${BASE}/restaurants/?_per_page=${PER_PAGINA}${p > 1 ? `&_paged=${p}` : ''}`;
  const eerste = await haal(url(1));
  const items = parseItems(eerste);
  const totaal = totaalAantal(eerste) ?? items.length;
  const paginas = Math.ceil(totaal / Math.max(1, items.length));

  const rest = await metPool(
    Array.from({ length: Math.max(0, paginas - 1) }, (_, i) => () =>
      haal(url(i + 2)).then(parseItems).catch(() => [])
    ),
    4
  );

  const perSlug = new Map();
  for (const item of [...items, ...rest.flat()]) {
    if (!perSlug.has(item.slug)) perSlug.set(item.slug, item);
  }
  const zaken = [...perSlug.values()].map((z) => ({ ...z, ...ontleedAdres(z.adres) }));
  const nederlandse = zaken.filter((z) => z.nederland);

  console.log(`   ${zaken.length} zaken, waarvan ${nederlandse.length} in Nederland.\n`);

  console.log('Provincies opzoeken bij PDOK ...');
  let gereed = 0;
  for (const z of nederlandse) {
    z.provincie = await zoekProvincie(z.postcode, z.stad);
    if (++gereed % 50 === 0) process.stdout.write(`   ${gereed}/${nederlandse.length}\r`);
  }
  console.log(`   ${cache.size} postcodegebieden opgezocht.\n`);

  const tel = (lijst, sleutel) => {
    const m = new Map();
    for (const z of lijst) {
      const k = z[sleutel] || 'onbekend';
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  const perProvincie = tel(nederlandse, 'provincie');
  const perStad = tel(nederlandse, 'stad');

  console.log('═'.repeat(44));
  console.log(`PER PROVINCIE — ${nederlandse.length} zaken in Nederland\n`);
  for (const [naam, n] of perProvincie) {
    console.log(`   ${String(n).padStart(4)}  ${naam}`);
  }

  console.log(`\nTOP 25 STEDEN\n`);
  for (const [naam, n] of perStad.slice(0, 25)) {
    console.log(`   ${String(n).padStart(4)}  ${naam}`);
  }

  const buitenland = zaken.filter((z) => !z.nederland);
  if (buitenland.length) {
    console.log(`\nBUITENLAND — ${buitenland.length} zaken`);
    for (const [naam, n] of tel(buitenland, 'stad')) {
      console.log(`   ${String(n).padStart(4)}  ${naam}`);
    }
  }

  const csvVeld = (v) => (/[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  const regels = [
    'soort;naam;aantal',
    ...perProvincie.map(([n, a]) => `provincie;${csvVeld(n)};${a}`),
    ...perStad.map(([n, a]) => `stad;${csvVeld(n)};${a}`),
  ];
  const bestand = path.join(__dirname, 'regio-telling.csv');
  fs.writeFileSync(bestand, '﻿' + regels.join('\n'), 'utf8');
  console.log(`\n✅ ${bestand}`);
})().catch((e) => {
  console.error('\nFout:', e.message);
  process.exit(1);
});
