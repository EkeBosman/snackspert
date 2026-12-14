#!/usr/bin/env python3
"""
Beeldmateriaal voor het persbericht: een header en een compositie van drie
schermen naast elkaar.

Redacties willen aanleverbaar beeld — niet drie losse telefoonschermen die ze
zelf moeten uitknippen. De compositie is wat er doorgaans bij een artikel komt
te staan; de losse schermen zitten erbij voor wie zelf wil kiezen.

Gebruik: python3 scripts/maak-pers-beeld.py
"""

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pathlib import Path

HIER = Path(__file__).resolve().parent.parent
ASSETS = HIER / 'assets'
SCHERMEN = HIER / 'winkel-assets' / 'screenshots-ios' / '1179x2556'
UIT = HIER / 'pers'
UIT.mkdir(exist_ok=True)

DONKER = (26, 21, 18)       # #1A1512
GOUD = (237, 170, 45)       # #EDAA2D
FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'


def banner(breedte: int, hoogte: int, logo_deel: float, tagline: str) -> Image.Image:
    """Woordmerk met tagline, gecentreerd op de merkachtergrond."""
    doek = Image.new('RGB', (breedte, hoogte), DONKER)

    woordmerk = Image.open(ASSETS / 'SNACKSPERT_LOGO_SB_PIXEL.png').convert('RGBA')
    doel = int(breedte * logo_deel)
    schaal = doel / woordmerk.width
    woordmerk = woordmerk.resize((doel, int(woordmerk.height * schaal)), Image.LANCZOS)

    tekengrootte = max(14, int(hoogte * 0.055))
    font = ImageFont.truetype(FONT, tekengrootte)
    teken = ImageDraw.Draw(doek)

    spatie = max(2, int(tekengrootte * 0.16))
    tekstbreedte = sum(teken.textlength(c, font=font) + spatie for c in tagline) - spatie

    tussen = int(hoogte * 0.07)
    blok = woordmerk.height + tussen + tekengrootte
    top = (hoogte - blok) // 2

    doek.paste(woordmerk, ((breedte - woordmerk.width) // 2, top), woordmerk)

    x = (breedte - tekstbreedte) / 2
    y = top + woordmerk.height + tussen
    for c in tagline:
        teken.text((x, y), c, font=font, fill=GOUD)
        x += teken.textlength(c, font=font) + spatie

    return doek


def afgerond(im: Image.Image, straal: int) -> Image.Image:
    """Ronde hoeken, zodat een schermafbeelding als telefoon leest."""
    masker = Image.new('L', im.size, 0)
    ImageDraw.Draw(masker).rounded_rectangle([0, 0, im.width - 1, im.height - 1],
                                             radius=straal, fill=255)
    uit = im.convert('RGBA')
    uit.putalpha(masker)
    return uit


def metSchaduw(doek: Image.Image, scherm: Image.Image, midden_x: int, top: int) -> None:
    """Plak een scherm met een zachte schaduw eronder."""
    marge = 60
    schaduw = Image.new('RGBA', (scherm.width + marge * 2, scherm.height + marge * 2), (0, 0, 0, 0))
    ImageDraw.Draw(schaduw).rounded_rectangle(
        [marge, marge + 14, marge + scherm.width, marge + scherm.height + 14],
        radius=46, fill=(0, 0, 0, 150)
    )
    schaduw = schaduw.filter(ImageFilter.GaussianBlur(26))

    x = midden_x - scherm.width // 2
    doek.alpha_composite(schaduw, (x - marge, top - marge))
    doek.alpha_composite(scherm, (x, top))


# ── 1. Header voor bovenaan het persbericht ─────────────────────
banner(2400, 900, 0.52, 'ALLE SNACKS, EERLIJK GETEST').save(UIT / 'persbericht-header.png')
print('persbericht-header.png        2400x900')

# ── 2. Drie schermen naast elkaar ───────────────────────────────
B, H = 2400, 1500
doek = Image.new('RGBA', (B, H), DONKER + (255,))

# De kaart in het midden en groter: dat is waar de app om draait.
opstelling = [
    ('2-lijst.png', 980, B // 2 - 700),
    ('1-kaart.png', 1180, B // 2),
    ('3-filter.png', 980, B // 2 + 700),
]

for bestand, hoogte, midden_x in opstelling:
    scherm = Image.open(SCHERMEN / bestand).convert('RGB')
    breedte = round(scherm.width * (hoogte / scherm.height))
    scherm = afgerond(scherm.resize((breedte, hoogte), Image.LANCZOS), 44)
    metSchaduw(doek, scherm, midden_x, (H - hoogte) // 2)

doek.convert('RGB').save(UIT / 'snackspert-app-schermen.png')
print('snackspert-app-schermen.png   2400x1500')

# ── 3. De losse schermen, voor wie zelf wil kiezen ──────────────
for bestand in sorted(SCHERMEN.glob('*.png')):
    Image.open(bestand).convert('RGB').save(UIT / f'scherm-{bestand.name}')
    print(f'scherm-{bestand.name}')

# ── 4. Het app-icoon, los ───────────────────────────────────────
Image.open(ASSETS / 'icon.png').convert('RGB').resize((1024, 1024), Image.LANCZOS) \
    .save(UIT / 'app-icoon.png')
print('app-icoon.png                 1024x1024')
