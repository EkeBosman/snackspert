# Ontbrekende gegevens — 6 coördinaten en 5 categorieën

Opgezocht op 15 december 2026, op basis van de live gegevens van snackspert.nl.

Van de 777 restaurants misten er zes coördinaten (die krijgen geen pin op de
kaart) en vijf een categorie (die verschijnen onder geen enkel filter). Hieronder
staat per restaurant wat er ingevuld moet worden.

---

## 1. De zes zonder coördinaten

Coördinaten opgezocht via OpenStreetMap, op het adres dat al op de site staat.

| Restaurant | Adres | Breedte (lat) | Lengte (lng) | Zeker? |
|---|---|---|---|---|
| **De Vuursche Boer** | Dorpsstraat 34, Lage Vuursche | `52.1788121` | `5.2220962` | ✅ op naam gevonden |
| **Frituur COLYNY** | Nieuwpoortkeiweg 2, Veurne (B) | `51.0735970` | `2.6678347` | ✅ op naam gevonden |
| **Davie's** | Tweede Leliedwarsstraat 13, Amsterdam | `52.3754671` | `4.8808289` | ✅ adres klopt exact |
| **Datz Deli** | 69 Clinton St, New York | `40.7193579` | `-73.9851160` | ✅ adres klopt exact |
| **Veganees** | Eerste Constantijn Huygensstraat 45H, Amsterdam | `52.3638495` | `4.8748140` | ⚠️ zie noot |
| **Cooperativa Pescatori Pesce Pazzo** | Via Scalo 4, Camogli (I) | `44.3515479` | `9.1517050` | ⚠️ zie noot |

**Noot bij Veganees:** op huisnummer 45 staat in OpenStreetMap nog "Cafe
Kompleet" geregistreerd. Het adres klopt, maar de zaak is daar kennelijk
veranderd — of Veganees zit op 45**H**, een deur ernaast. De pin komt hoe dan ook
op de goede plek op straat te staan.

**Noot bij Cooperativa Pescatori Pesce Pazzo:** op dit adres staat in
OpenStreetMap een havenkantoor. De straat heet daar voluit "Via Scalo al Porto".
Het is de haven van Camogli, dus de pin komt goed uit, maar als je het precies
wilt hebben kun je hem in Google Maps even naast de kade leggen.

---

## 2. De vijf zonder categorie

Gekozen uit je eigen 19 categorieën, op basis van wat je zelf in de recensie
schreef. De reden staat erbij, zodat je kunt zien waar het op gebaseerd is.

| Restaurant | Categorie | Waarom |
|---|---|---|
| **XO Grill** (Wenen) | **Hamburger** | "bekend als een van de betere burgertenten van Europa. De hotsmash was werkelijk waar geweldig" |
| **Sushi Noord** (Amsterdam) | **Aziatisch** | Volledig een sushizaak: "een van de beste sushi ervaringen die ik in mijn leven heb gehad" |
| **Poppy's** (Amsterdam) | **Aziatisch** | Bao buns met rendang van jackfruit, bao met crispy kip, bloemkool tenders |
| **Candela Food Trailer** (Aruba) | **Frietpatat** | Een doos steak fries met kaas en saus: "de frietpatat dun en krokant, de kaas in groten getale aanwezig" |
| **Soulfood Amsterdam Noord** | **Aziatisch** *(of Overig)* | Surinaamse satéstokjes met pindasaus — zie keuze hieronder |

**Keuze bij Soulfood Amsterdam Noord:** je hebt geen categorie "Surinaams". De
saté en pindasaus komen uit de Javaans-Indonesische keuken, dus *Aziatisch* ligt
het dichtst bij. Vind je dat te ver gezocht voor een Surinaamse zaak, dan is
*Overig* de eerlijkere keuze. Jouw site, jouw indeling — zeg maar wat je wilt.

---

## 3. Hoe vul je dit in

Open in WordPress elk restaurant en zoek de velden voor de locatie. Hoe dat
eruitziet hangt af van hoe de site is gebouwd:

- **Is het een kaartveld** (een zoekbalk met een kaartje eronder)? Typ dan
  gewoon het adres in dat zoekbalkje en klik de suggestie aan. De coördinaten
  vullen zichzelf dan in en je hoeft geen getallen over te tikken.
- **Zijn het twee losse velden** met getallen erin? Vul dan de twee waarden uit
  de tabel in. Let op het minteken bij Datz Deli (`-73.9851160`) — dat hoort erbij,
  New York ligt ten westen van Greenwich.

De andere 771 restaurants hebben die velden al gevuld, dus open er desnoods
eentje die wél goed staat om te zien welk veld je moet hebben.

De categorie is het gewone categorie-vinkje bij het restaurant, dezelfde lijst
als bij alle andere.

**Daarna:** de app haalt zijn gegevens elke keer vers op, dus zodra dit in
WordPress staat, verschijnen de pins en de filters vanzelf. Er hoeft niets aan
de app te gebeuren.

---

## 4. Nog iets dat opviel

De pagina van **XO Grill** bevat zelf geen recensietekst — alleen een verwijzing
naar het overzichtsartikel over Wenen. In de app opent die recensie dus vrijwel
leeg. Mogelijk geldt dat voor meer restaurants die uit zo'n stedenartikel komen.
Als je wilt kan dat nagelopen worden, dan weet je welke pagina's nog tekst
missen.
