#!/usr/bin/env node
/**
 * Plakt de toevoegdatums aan de meegeleverde restaurantlijst.
 *
 * Hoort bij ververs-meegeleverde-lijst.sh. Zonder deze stap haalt elke verse
 * installatie de datums zelf op — acht aanvragen naar /wp-json/wp/v2/restaurant,
 * precies het adres dat de beheerder van de site niet meer wil zien. Nu gebeurt
 * dat hier, eens per maand.
 *
 * Gebruik: node scripts/voeg-datums-toe.js <lijst.json> <datums.ndjson>
 */
const fs = require('fs');

const [, , lijstPad, datumPad] = process.argv;
if (!lijstPad || !datumPad) {
  console.error('Gebruik: node scripts/voeg-datums-toe.js <lijst.json> <datums.ndjson>');
  process.exit(1);
}

const lijst = JSON.parse(fs.readFileSync(lijstPad, 'utf8'));

const datums = new Map();
for (const regel of fs.readFileSync(datumPad, 'utf8').split('\n')) {
  if (!regel.trim()) continue;
  for (const rij of JSON.parse(regel)) {
    if (rij.slug && rij.date) datums.set(rij.slug, rij.date);
  }
}

let raak = 0;
for (const r of lijst) {
  const d = datums.get(r.slug);
  if (d) {
    r.datum = d;
    raak++;
  }
}

// Zonder datums sorteert de lijst op naam in plaats van op "nieuwste". Dat is
// geen ramp, maar het is wel stilletjes de knop uitzetten waar om gevraagd is.
if (raak === 0) {
  console.error('Gestopt: geen enkele datum gevonden. Klopt het adres nog?');
  process.exit(1);
}

fs.writeFileSync(lijstPad, JSON.stringify(lijst));
console.log(`  ${raak} van de ${lijst.length} kregen een datum`);
