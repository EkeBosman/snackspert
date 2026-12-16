#!/usr/bin/env python3
"""
Tekent de kaartpin als afbeelding, in drie schermdichtheden.

Waarom: react-native-maps maakt van een zelfgetekende pin één keer een
foto, per marker. Met ~770 markers zijn dat 770 foto's bij het opstarten, en
nog eens zoveel zodra er iets verandert. Dat was traag en het gaf lege of
verkeerd geplaatste pins.

Een kant-en-klare afbeelding hoeft niet gefotografeerd te worden: iedere
marker verwijst naar hetzelfde bestand. Twee stuks volstaan — gewoon en
afgevinkt.

Gebruik: python3 scripts/maak-pin-afbeeldingen.py
"""

from pathlib import Path
from PIL import Image, ImageDraw

HIER = Path(__file__).resolve().parent.parent
UIT = HIER / 'assets'

RAND = (34, 34, 34, 255)       # antraciet
WIT = (255, 255, 255, 255)
GOUD = (244, 180, 0, 255)

# Maat in punten; de bestanden worden op 1x, 2x en 3x weggeschreven.
BREEDTE = 26
HOOGTE = 34


def silhouet(d, b, h, kleur, krimp: int) -> None:
    """De hele vorm in één kleur: ronde kop met een punt eronder.

    Door hem twee keer te tekenen — eerst groot in de randkleur, dan kleiner
    in de vulkleur — loopt de rand netjes rond de héle pin door, in plaats van
    dwars door de punt heen.
    """
    straal = b // 2 - krimp
    mid = b // 2
    kop_mid = b // 2
    # De punt loopt van de zijkanten van de cirkel naar de voet. Iets binnen de
    # cirkel beginnen, zodat de twee vormen in elkaar overlopen.
    d.polygon(
        [
            (mid - straal * 72 // 100, kop_mid + straal * 50 // 100),
            (mid + straal * 72 // 100, kop_mid + straal * 50 // 100),
            (mid, h - krimp),
        ],
        fill=kleur,
    )
    d.ellipse([mid - straal, kop_mid - straal, mid + straal, kop_mid + straal], fill=kleur)


def teken(vul, stip, schaal: int) -> Image.Image:
    # Ruim op een vergroting tekenen en daarna verkleinen, zodat de randen
    # glad worden in plaats van getrapt.
    f = schaal * 8
    b, h = BREEDTE * f, HOOGTE * f
    im = Image.new('RGBA', (b, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    randdikte = max(f * 3 // 2, 1)

    silhouet(d, b, h, RAND, 0)
    silhouet(d, b, h, vul, randdikte)

    # De stip in het hart van de kop.
    straal = b // 2
    s = straal // 3
    d.ellipse([straal - s, straal - s, straal + s, straal + s], fill=stip)

    return im.resize((BREEDTE * schaal, HOOGTE * schaal), Image.LANCZOS)


def main() -> None:
    UIT.mkdir(parents=True, exist_ok=True)
    gemaakt = []
    for naam, vul, stip in [
        ('pin', WIT, GOUD),
        ('pin-bezocht', GOUD, WIT),
    ]:
        for schaal, achtervoegsel in [(1, ''), (2, '@2x'), (3, '@3x')]:
            pad = UIT / f'{naam}{achtervoegsel}.png'
            teken(vul, stip, schaal).save(pad)
            gemaakt.append(f'{pad.name} ({BREEDTE * schaal}x{HOOGTE * schaal})')

    for g in gemaakt:
        print('  ' + g)
    print(f'\n{len(gemaakt)} bestanden in {UIT}')


if __name__ == '__main__':
    main()
