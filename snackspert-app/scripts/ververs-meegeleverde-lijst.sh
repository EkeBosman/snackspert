#!/usr/bin/env bash
# Werkt de restaurantlijst bij die in de app wordt meegeleverd.
#
# Die kopie is wat iemand ziet bij de allereerste start, voordat er iets is
# opgehaald. Hoe verser hij is, hoe minder een nieuwe gebruiker mist als het
# ophalen die eerste keer niet lukt. Eens per maand is ruim voldoende.
#
# Gebruik: bash scripts/ververs-meegeleverde-lijst.sh
set -euo pipefail

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DOEL="$HIER/assets/restaurants.json"
TIJDELIJK="$(mktemp)"
trap 'rm -f "$TIJDELIJK"' EXIT

echo "Ophalen ..."
curl -sS --fail -A "Snackspert-app/1.0 (+https://snackspert.nl)" \
  -o "$TIJDELIJK" \
  "https://snackspert.nl/wp-json/snackspert/v1/app"

AANTAL=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$TIJDELIJK','utf8')).length)")

# Niet klakkeloos overschrijven: een half antwoord zou de app bij de eerste
# start een lege lijst tonen, en dat is precies wat deze kopie moet voorkomen.
if [ "$AANTAL" -lt 500 ]; then
  echo "Gestopt: maar $AANTAL restaurants in het antwoord. Dat klopt niet." >&2
  exit 1
fi

# De toevoegdatums erbij. Het endpoint stuurt ze niet mee, en zonder deze stap
# haalt elke verse installatie ze zelf op: acht aanvragen naar het adres dat de
# beheerder van de site juist niet meer wil zien. Nu gebeurt dat hier, eens per
# maand, in plaats van op elke telefoon.
echo "Datums erbij halen ..."
DATUMS="$(mktemp)"
trap 'rm -f "$TIJDELIJK" "$DATUMS"' EXIT
: > "$DATUMS"
PAGINA=1
while [ "$PAGINA" -le 15 ]; do
  RIJ="$(mktemp)"
  if ! curl -sS --fail -A "Snackspert-app/1.0 (+https://snackspert.nl)" \
      -o "$RIJ" \
      "https://snackspert.nl/wp-json/wp/v2/restaurant?per_page=100&page=$PAGINA&orderby=date&_fields=slug,date"; then
    rm -f "$RIJ"
    break
  fi
  OP_PAGINA=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$RIJ','utf8')).length)")
  cat "$RIJ" >> "$DATUMS"
  echo >> "$DATUMS"
  rm -f "$RIJ"
  [ "$OP_PAGINA" -lt 100 ] && break
  PAGINA=$((PAGINA + 1))
done

node "$HIER/scripts/voeg-datums-toe.js" "$TIJDELIJK" "$DATUMS"

OUD=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$DOEL','utf8')).length)" 2>/dev/null || echo 0)
cp "$TIJDELIJK" "$DOEL"
echo "Bijgewerkt: $OUD -> $AANTAL restaurants."
echo
echo "Controleer de omzetting nog even:"
echo "  npx tsc --project scripts/tsconfig.endpoint.json && node .test-build/scripts/test-endpoint.js assets/restaurants.json"
