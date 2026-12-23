#!/usr/bin/env python3
"""
Maakt een vierkant splash-logo voor Android.

Waarom apart: vanaf Android 12 zet het systeem het splash-logo in een rond
masker, waarvan alleen de binnenste tweederde zichtbaar is. Het Snackspert-logo
is ruim drie keer zo breed als hoog, dus de randen vielen weg — in beeld bleef
"Snacksper" over.

Dit zet hetzelfde logo op een vierkant doorzichtig vlak, klein genoeg om
helemaal binnen die cirkel te vallen.

Gebruik: python3 scripts/maak-android-splash.py
"""

from pathlib import Path
from PIL import Image

HIER = Path(__file__).resolve().parent.parent
BRON = HIER / 'assets' / 'SNACKSPERT_LOGO_SB_PIXEL.png'
DOEL = HIER / 'assets' / 'splash-android.png'

ZIJDE = 1152                # ruim genoeg voor de dichtste schermen
# De zichtbare cirkel is tweederde van het vlak. Daar blijven we met 56% ruim
# binnen, zodat er ook bij afrondingsverschillen niets wordt afgesneden.
DEEL_BREED = 0.56


def main() -> None:
    logo = Image.open(BRON).convert('RGBA')
    breed = int(ZIJDE * DEEL_BREED)
    hoog = max(1, round(breed * logo.height / logo.width))
    klein = logo.resize((breed, hoog), Image.LANCZOS)

    vlak = Image.new('RGBA', (ZIJDE, ZIJDE), (0, 0, 0, 0))
    vlak.alpha_composite(klein, ((ZIJDE - breed) // 2, (ZIJDE - hoog) // 2))
    vlak.save(DOEL)

    # Controle: past het binnen de zichtbare cirkel?
    straal = ZIJDE / 3                      # tweederde doorsnede
    hoek = ((breed / 2) ** 2 + (hoog / 2) ** 2) ** 0.5
    print(f'{DOEL.name}: {ZIJDE}x{ZIJDE}, logo {breed}x{hoog}')
    print(f'hoekpunt op {hoek:.0f} px van het midden, cirkel heeft straal {straal:.0f} px')
    print('past binnen de cirkel' if hoek <= straal else 'PAST NIET — maak DEEL_BREED kleiner')


if __name__ == '__main__':
    main()
