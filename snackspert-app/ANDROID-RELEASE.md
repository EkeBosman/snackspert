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

## 1. Eerst dit — het lost de grijze kaart meteen op

Je testers melden een grijze kaart. Dat zit niet in de app maar in de
sleutelbeperking bij Google, en het is aan de serverkant op te lossen: **geen
nieuwe build, geen update nodig**. Binnen een paar minuten werkt het bij
iedereen die de app al heeft.

De reden, in Google's eigen woorden: *"Omdat Google de uiteindelijke APK
ondertekent, moet je bij je API-providers de vingerafdruk registreren van de
app-ondertekeningssleutel die Google beheert, en niet alleen die van je lokale
uploadsleutel."*

### In de Play Console (Nederlandstalig)

Het menu is verplaatst; het heet niet meer "Release > Setup".

1. Selecteer je app
2. **Beveiligd met Play → Play Store-beveiliging → App-ondertekening van Play
   beheren**
3. Scroll naar het gedeelte **App-ondertekeningssleutel**
4. Kopieer de **SHA-1-vingerafdruk** daar

Let op: dat is een ander gedeelte dan **Uploadsleutelcertificaat**. Die van de
uploadsleutel heb je al — dat is
`D1:77:9E:4C:8A:12:35:50:3E:AC:23:43:E6:4B:2E:87:46:98:A5:BE`.

Zie je er drie staan in plaats van één? Dan gebruikt je app hybride
ondertekening en moet je ze **alle drie** registreren.

### In de Google Cloud Console

1. **API's en services → Inloggegevens** (*APIs & Services → Credentials*)
2. Klik je Android-sleutel aan
3. Onder **Applicatiebeperkingen → Android-apps** (*Application restrictions →
   Android apps*) een regel toevoegen:
   - Pakketnaam: `nl.snackspert.app`
   - SHA-1: `88:15:82:1F:27:B8:DB:1A:6D:F1:49:0B:A8:3E:2A:03:D1:43:AD:33`
4. Opslaan

De Android-sleutel is `AIzaSyBBtvh0w6Of1BFAAjE9rssVlfwZTVdE2BI`. Controleer ook
dat onder **API-beperkingen** de *Maps SDK for Android* is toegestaan, en dat je
in het juiste project zit — bovenin stond "My First Project".

Daarna staan er **twee** (of vier bij hybride ondertekening).

---

## 2. De 403 wegwerken met een nieuwe build

De grijze kaart is daarmee weg, maar de 403 zit in de app zelf: je testers
draaien de build van 8 december, en die doet zich nog voor als Safari — precies
waar de beveiliging van je site op blokkeert.

Draadloos repareren kan niet. Dat zou betekenen dat de vingerafdruk van 8
december nagemaakt moet worden, en daar zitten te veel wijzigingen tussen.

```
npx eas-cli build --platform android --profile production
```

Zet die bundel op je testtrack, zodat je 930 testers hem via de gewone
Play-update krijgen:

**Testen en releasen → Testen → Open test → Nieuwe release maken**

---

## 3. Play Console invullen

Ga naar **Testen en releasen → Productie → Nieuwe release maken**. De
onderstaande onderdelen zijn waarschijnlijk al ingevuld voor je open test;
loop ze na in plaats van ze opnieuw te doen.

### Handelaarsstatus (DSA)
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

## Stand van zaken (17 december)

- ✅ Tweede SHA-1 toegevoegd aan de Maps-sleutel
- ✅ Nieuwe build (1.0.2, version code 5) gemaakt en gepubliceerd naar de open test
- ✅ Vingerafdruk `e2ccf650…` staat in het updatescript, dus Android wordt
  voortaan meegecontroleerd bij elke draadloze update
- ⏳ **Maps SDK for Android**: staat nog op een streepje. Dat zegt voorlopig
  niets, want tot nu toe strandde de app vóór de kaart op de 403. Zodra testers
  de nieuwe build hebben en de kaart bereiken, hoort daar een getal te komen.
- ⏳ **Productie**: laat de open test eerst een dag staan.

---

## 1.0.3 (versiecode 6) — 23 december 2026

De kaartreparatie.

**Wat er mis was.** Op sommige Android-toestellen tekende de app een pikzwart
vlak met alleen het Google-logo. De gegevens kwamen wél binnen ("762 op de
kaart"), en de app stond niet in donkere modus — de balken waren gewoon
goudgeel en crème.

**Wat het niet was.** Niet de sleutel. Een geweigerde sleutel tekent een grijs
raster met "For development purposes only" eroverheen, en telt mee in de
Cloud Console. Uit de bundel zelf bleek de juiste sleutel op de juiste plek te
staan, als waarde van `com.google.android.geo.API_KEY`, met de kaartbibliotheek
in `classes3.dex`.

**Wat het wel was.** react-native-maps tekent onder de nieuwe architectuur op
sommige Android-toestellen geen kaart. Bekend probleem, met een melding op
precies deze opstelling (Expo SDK 54, react-native-maps 1.20.1):
https://github.com/expo/expo/issues/44659

**De reparatie.** `android.newArchEnabled: false` in app.json. Alleen Android;
iOS houdt Fabric, want daar werkt de kaart. Opwaarderen naar react-native-maps
1.29.11 was het alternatief, maar Expo houdt SDK 54 bewust op 1.20.1.

Bevestigd met een `preview`-build op het toestel dat de fout had.

**Ook in deze versie.** Het splash-logo was afgesneden: vanaf Android 12 zet
het systeem het in een rond masker waarvan alleen de binnenste tweederde
zichtbaar is, en het logo is 3,3 keer zo breed als hoog. Android krijgt nu een
eigen vierkant beeld (`scripts/maak-android-splash.py`).

**Let hierop:** staat er over een paar dagen een getal bij Maps SDK for Android
in de Cloud Console? Zo ja, dan komt de kaart bij iedereen aan.
