# Android: van open test naar productie

Bijgewerkt 16 december 2026, nadat de Play Console liet zien hoe het er
werkelijk voor staat. De eerdere versie van dit document ging uit van een lege
start; dat klopte niet.

**Wat er al is:** de app staat sinds 8 december in **open test**, met 930
apparaten. Productie staat op 0. Het account is een **organisatieaccount**, dus
de eis van 12 testers en 14 dagen — die alleen voor persoonlijke accounts
geldt — is hier niet van toepassing.

**En die 930 zijn bij:** ik heb de updateserver bevraagd met de runtime van de
build van 8 december (`f80395d1…`). Die krijgt gewoon antwoord, dus al het werk
van deze week is daar draadloos aangekomen.

Omdat de app al in open test staat, zijn de verplichte formulieren
(privacybeleid, gegevensveiligheid, inhoudsclassificatie, doelgroep,
advertenties) vrijwel zeker al ingevuld — Play laat je anders niet testen.
Loop ze na in plaats van ze opnieuw te doen.

---

## Wat al klaar is

| | |
|---|---|
| App-code | Gedeeld met iOS. Alles van deze week zit erin. |
| Pakketnaam | `nl.snackspert.app` |
| Maps-sleutel | Staat in `app.json` |
| Rechten | Alleen locatie. Vier ongewenste rechten actief geblokkeerd, waaronder de reclame-id. |
| Icoon | `winkel-assets/play-icoon-512.png` — 512×512 ✓ |
| Koptekst-afbeelding | `winkel-assets/play-header-1024x500.png` — exact 1024×500 ✓ |
| Schermafbeeldingen | `winkel-assets/screenshots-play/` — 1278×2556, verhouding precies 2:1 ✓ |
| Winkelteksten | `winkel-assets/play-teksten.txt`, bijgewerkt |
| Privacybeleid | https://snackspert.nl/privacy/ |

Eén kanttekening: de schermafbeeldingen zijn van vóór de clusterkaart. Op de
kaartfoto staat nog een zee van losse pins. Niet blokkerend, maar je kunt hem
beter opnieuw maken zodra je de Android-app op je toestel hebt.

---

## 1. Eerst dit, anders is de kaart grijs

**De tweede SHA-1.** Google ondertekent je app opnieuw bij het uitleveren. De
handtekening die gebruikers krijgen is dus een ándere dan die van jouw
keystore. Staat alleen die van jou bij de Maps-sleutel, dan werkt de kaart bij
jou prima en blijft hij **grijs voor iedereen die de app uit de Play Store
haalt**.

1. Play Console → **Release → Setup → App signing**
2. Kopieer de **SHA-1 certificate fingerprint** onder *App signing key
   certificate* (niet die onder *Upload key certificate* — die heb je al).
3. Google Cloud Console → **APIs & Services → Credentials** → je Android-sleutel
4. Onder *Application restrictions → Android apps* een tweede regel toevoegen:
   pakketnaam `nl.snackspert.app` + die SHA-1.

Je hebt er daarna **twee** staan. De jouwe is
`D1:77:9E:4C:8A:12:35:50:3E:AC:23:43:E6:4B:2E:87:46:98:A5:BE`.

---

## 2. Bouwen

```
npx eas-cli build --platform android --profile production
```

Dat levert een `.aab` op (app bundle), wat Google wil. EAS maakt de eerste keer
een keystore voor je aan en bewaart die — raak je die kwijt, dan kun je nooit
meer een update uitbrengen onder dezelfde app, dus laat EAS hem beheren.

---

## 3. Play Console invullen

### Trader status (DSA)
Net als bij Apple verplicht in de EU, en met dezelfde gegevens: Postbus 36057,
1020MB Amsterdam, en je telefoonnummer. Ook hier wordt het **openbaar
getoond**, dus gebruik hetzelfde nummer dat je bij Apple wil hebben staan — niet
je privénummer.

### App-inhoud → Privacybeleid
`https://snackspert.nl/privacy/`

### App-inhoud → Advertenties
**Nee**, de app bevat geen advertenties.

### App-inhoud → App-toegang
**Alle functionaliteit is beschikbaar zonder speciale toegang.** Er zijn geen
accounts, geen inloggegevens nodig.

### App-inhoud → Doelgroep
13 jaar en ouder. De app is niet op kinderen gericht.

### App-inhoud → Inhoudsclassificatie
Vragenlijst invullen als *Nutsvoorziening / Eten en drinken*. Alles nee: geen
geweld, geen seks, geen gokken, geen drugs. Let op één vraag die mensen
verkeerd beantwoorden: er zit **geen** door gebruikers gegenereerde inhoud in —
alle recensies schrijf jij.

---

## 4. Gegevensveiligheid — hier moet je precies zijn

Dit formulier onderteken je. Ik heb nagekeken wat de app werkelijk verstuurt,
want wat je bedoelt en wat er gebeurt is niet hetzelfde gebleken.

**Wat de app verzamelt, en waarom:**

| Gegeven | Verzameld? | Toelichting |
|---|---|---|
| **Locatie** (bij benadering en precies) | Ja, aanvinken | Wordt gebruikt voor "dichtbij" en de blauwe stip. De app stuurt hem nergens heen, maar de Google Maps-component doet dat wel. Zie hieronder. |
| **Crashlogboeken** | Ja | Gaan naar Sentry als er iets misgaat. |
| **Diagnostische gegevens** | Ja | Toesteltype, geheugen, versie — dat zit in elke Sentry-melding. |
| **Apparaat- of andere ID's** | Ja | Sentry zet een kenmerk per installatie in native meldingen. Geen naam, geen e-mail, geen reclame-id — maar het is wel een ID. |
| Naam, e-mail, contacten, foto's, berichten | Nee | De app vraagt er niet om en heeft geen accounts. |

Bij elk aangevinkt gegeven:
- **Wordt het gedeeld met derden?** Nee. Sentry verwerkt het namens jou; dat
  telt bij Google als "verzameld", niet als "gedeeld".
- **Is het verplicht?** Locatie: nee, optioneel (de app werkt zonder). De rest:
  verplicht.
- **Doel:** App-functionaliteit en analyse van crashes.
- **Wordt het versleuteld verstuurd?** Ja.
- **Kan de gebruiker om verwijdering vragen?** Ja, via info@snackspert.nl.

**Over locatie, waar je zelf een afweging moet maken.** Jouw app stuurt de
locatie zelf nergens heen. Maar in de meldingen van deze week zag ik verkeer
naar `clients4.google.com/glm/mmap` — dat is de Google Maps-component die zijn
eigen gegevens verstuurt. Veel ontwikkelaars vinken locatie daarom toch aan.
Mijn advies: aanvinken. Te veel verklaren kost je niets; te weinig verklaren
is een reden voor verwijdering.

---

## 5. De testeis — niet van toepassing

De eis van 12 testers gedurende 14 dagen geldt voor **persoonlijke**
ontwikkelaarsaccounts die na 13 november 2023 zijn aangemaakt. Jouw account is
een **organisatieaccount**, dus die eis geldt hier niet. Je kunt rechtstreeks
naar productie.

---

## 6. Na publicatie

De Android-updates lopen via dezelfde draadloze weg als bij iOS, maar met een
**eigen vingerafdruk**. Die staat los van die van iOS. Het script
`update-huidige-gebruikers.js` controleert op dit moment alleen de iOS-kant;
als je Android live hebt, moet dat erbij.

---

## Wat ik nog van je nodig heb

1. De **tweede SHA-1** uit Play Console → Release → Setup → App signing.
2. De **status van je tracks**: staat er een melding over de gesloten test?
