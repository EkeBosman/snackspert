# Versie 1.0.2 — wat erin zit en wat je moet invullen

Gebouwd van commit `248a68f`. Vingerafdruk: `0d7bb72cd115016f126512347cda8433f6f079c2`.

---

## Voor App Store Connect: "Wat is er nieuw"

Dit veld is voor je gebruikers, dus in het Nederlands. Plak dit:

```
Een snellere, overzichtelijkere kaart.

• Zaken die dicht bij elkaar liggen worden nu samengevat tot één bolletje met
  een aantal erin. Tik erop en de kaart zoomt in. Op drukke plekken zoals
  Amsterdam scheelt dat enorm.
• De kaart is een stuk lichter geworden, vooral op oudere toestellen.
• Tik je op een pin, dan is nu te zien welke je gekozen hebt.
• De lijst staat standaard op nieuwste eerst, zodat je ziet wat er net bij is.
• Een stad kiezen geeft nu alleen zaken in díe stad.
• Kleine correcties in adressen en in de knoppen boven de lijst.
```

**Let op:** schrijf dit in het Nederlands, maar alle communicatie *met Apple*
(Resolution Center, App Review Information, een verzoek om versnelde
beoordeling) blijft Engels. App Review leest geen Nederlands.

---

## Wat er technisch in zit

| Onderwerp | Wat er veranderd is |
|---|---|
| **Kaart** | Clustert, en tekent alleen wat in beeld is: 51 pins voor heel Nederland in plaats van 771 |
| **Pin** | Aangetikte pin krijgt een ring en ligt bovenop zijn buren |
| **Lijst** | Sorteert op nieuwste toegevoegd; opgeslagen-lijst begrensd |
| **Filter stad** | Vergelijkt op stad in plaats van "komt voor in het adres" |
| **Adressen** | `<br>` uit de opmaak verschijnt niet meer in beeld |
| **Knoppen** | Sorteerrij heeft ruimte gekregen, met een scheidingslijn |
| **Over-scherm** | Toont welke versie of update er draait |
| **Sentry** | Debugsymbolen worden nu meegestuurd, dus stacktraces worden leesbaar |
| **Terug-knop** | Nog niet opgelost — wel gemeten, zie hieronder |

---

## Wat er NIET in zit

**De terug-knop die vanaf de tweede zaak hapert.** Vier verklaringen waren
fout, en de fix die leek te werken zit in build 10 waar het probleem nog
steeds optreedt. Deze build **meet** het in plaats van het te raden: hij legt
vast of de druk aankomt, hoe lang `router.back()` duurt en hoe lang het
opruimen van het scherm duurt.

Twee mogelijke uitkomsten in Sentry:

- Zie je `traag: recensie opruimen` met een hoge duur → het is het opruimen van
  de tweede Google Maps die aan elk recensiescherm hangt.
- Zie je wel `terugknop ingedrukt` maar daarna niets → dan hangt de app, en is
  het een geheugenprobleem. De clusterkaart in deze versie maakt dat dan
  waarschijnlijk vanzelf beter.

---

## Na het inzenden: niet vergeten

1.0.2 staat inmiddels live. In `scripts/update-huidige-gebruikers.js` staat nu
een **lijst** met elke versie die bij gebruikers op het toestel staat, en het
script publiceert voor elk ervan apart. Zolang mensen nog op 1.0.1 zitten,
blijven beide in die lijst staan:

```js
const WINKELVERSIES = [
  { versie: '1.0.2', zonderPlugins: [], ... },
  { versie: '1.0.1', zonderPlugins: ['@sentry/react-native/expo'], ... },
];
```

Haal 1.0.1 eruit zodra vrijwel niemand er meer op zit.

Haal die waarde op met:

```
npx eas-cli build:list --platform ios --limit 1
```

Neem hem over uit het veld **Fingerprint** — niet uit een berekening op je
eigen map. Dan vergelijkt de controle het project met zichzelf en slaat hij
nooit meer aan, en dat is precies waar hij voor bedoeld is.

Tot die build live is, weigert het updatescript te publiceren. Dat is goed:
een update met de nieuwe vingerafdruk zou bij niemand aankomen.
