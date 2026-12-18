# De site weigert de app opnieuw — 403 bij sommige bezoekers

18 december 2026

## Wat er gebeurt

De app krijgt bij een deel van de gebruikers **HTTP 403** terug van de site.
Niet bij iedereen, en niet altijd — maar wie het treft, krijgt de app helemaal
niet aan de praat. Bij een nieuwe installatie is er geen cache om op terug te
vallen en blijft het scherm op "Laden mislukt" staan.

Dit is dezelfde klacht als op 14 december. Toen bleek de oorzaak een regel die
de User-Agent van de app blokkeerde. Dat is destijds opgelost door de app een
eerlijke User-Agent te geven. De 403 is nu terug, maar **selectief**.

## Wat precies geweigerd wordt

Alle drie de adressen die de app gebruikt:

```
GET https://snackspert.nl/wp-json/snackspert/v1/app              → 403
GET https://snackspert.nl/restaurants/?_per_page=200             → 403
GET https://snackspert.nl/wp-json/wp/v2/restaurant?per_page=100&page=1&_embed → 403
```

De app stuurt deze User-Agent mee:

```
Snackspert-app/1.0 (+https://snackspert.nl)
```

## Twee gemeten gevallen

| Wanneer | Toestel | Plaats | Resultaat |
|---|---|---|---|
| 17 dec, 22:46 | iPhone 13 | Amsterdam | 403 op alle drie de adressen |
| 18 dec, 13:39 | Samsung (Android) | Haarlem | Afgebroken na 67 s, geen gegevens |

## Waarom het geen app-probleem is

Vanaf een server buiten Nederland geven diezelfde drie adressen op ditzelfde
moment gewoon **200**, met exact dezelfde User-Agent. De app doet dus niets
anders dan wat werkt — de weigering hangt af van wie het vraagt.

Dat wijst op een regel die op IP, regio of aantal aanvragen werkt: een
beveiligingsmodule (mod_security of vergelijkbaar), of een snelheidslimiet bij
Cloudflare. Op 14 december gaf de 403 als tekst *"Request forbidden by
administrative rules"*, wat op mod_security wijst.

## Wat we graag willen weten

1. Staat er in de logs van de server of van Cloudflare waaróm deze aanvragen
   geweigerd worden? De regel-id of de reden is genoeg.
2. Is er een snelheidslimiet actief? De app is inmiddels bij duizenden mensen
   geïnstalleerd, en als er veel tegelijk opstarten kan dat een limiet raken.
3. Kan het endpoint `/wp-json/snackspert/v1/app` uitgezonderd worden van die
   regels? Dat is één adres, één aanvraag per gebruiker, en het is precies
   waarvoor het gemaakt is.

## Wat de app al doet om jullie te ontzien

- Eén aanvraag per start in plaats van bijna achthonderd.
- Het antwoord wordt op het toestel bewaard, dus bij een storing zien
  bestaande gebruikers gewoon hun lijst.
- Bij een time-out wordt het opnieuw geprobeerd in plaats van meteen over te
  schakelen op de zware route.
- Bij een 403 wordt níet opnieuw geprobeerd: een blokkade wordt niet beter van
  doorvragen.
