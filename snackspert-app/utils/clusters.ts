/**
 * Pins groeperen zodat de kaart er niet honderden tegelijk hoeft te tekenen.
 *
 * Waarom dit bestaat: de kaart tekende alle ~770 pins, altijd, ook die ver
 * buiten beeld. Op toestellen met weinig vrij geheugen leverde dat haperingen
 * van seconden.
 *
 * ── Waarom het daarna opnieuw is geschreven ───────────────────────────────
 *
 * De eerste versie berekende de vakken uit het zichtbare gebied. Daardoor
 * verschoven alle vakgrenzen zodra je de kaart ook maar een beetje bewoog, en
 * kreeg elke marker een nieuwe sleutel. React brak ze dan allemaal af en
 * bouwde ze opnieuw op — bij élke beweging.
 *
 * Dat kostte twee dingen: een trage kaart, en een crash. React Native beheert
 * de markers via een laag voor oude view-managers, en die liep stuk op al dat
 * wisselen:
 *
 *   NSRangeException — index 45 beyond bounds [0 .. 43]
 *   -[RCTLegacyViewManagerInteropComponentView finalizeUpdates:]
 *
 * Nu liggen de vakken op een vast rooster dat alleen bij een zoomstap
 * verspringt, en worden álle zaken ingedeeld in plaats van alleen die in
 * beeld. Schuiven verandert daardoor niets aan de indeling: je ziet dezelfde
 * bolletjes, met dezelfde aantallen, en er wordt alleen aan de randen iets
 * toegevoegd of weggehaald.
 *
 * Bewust zonder extra pakket: een pakket erbij kan de vingerafdruk van
 * expo-updates veranderen, en dan komt een draadloze update niet meer aan.
 */

export interface Punt {
  latitude: number;
  longitude: number;
}

export interface Gebied {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface Groep<T> {
  /** Stabiele sleutel voor React. Verandert niet als je de kaart verschuift. */
  sleutel: string;
  latitude: number;
  longitude: number;
  /** Eén lid betekent een gewone pin; meer leden een cluster. */
  leden: T[];
}

export interface GroepeerOpties {
  /**
   * Hoeveel zaken er minstens in een vak moeten liggen voordat ze worden
   * samengevat. Daaronder krijgt elke zaak gewoon zijn eigen pin.
   *
   * Dit is de knop waarmee je bepaalt hoe vol de kaart oogt. Te laag en je
   * ziet overal bolletjes met een 2 of een 3 erin — dat zegt niets en het
   * verbergt juist waar de zaken zitten.
   */
  minimumVoorCluster?: number;
  /**
   * Hoeveel ruimte buiten beeld meedoet, als deel van het beeld. Met 0.5 staan
   * pins er bij het schuiven al voordat ze in beeld komen.
   */
  marge?: number;
  /**
   * Hoe fijn het rooster is binnen een zoomstap. Hoger betekent kleinere
   * vakken en dus meer, kleinere groepen.
   */
  fijnheid?: number;
}

/**
 * Er zit bewust géén bovengrens op het aantal markers.
 *
 * Een grens zou betekenen dat de instellingen veranderen zodra je er net
 * overheen schuift, en dán verspringen alle sleutels alsnog — precies de
 * churn waar de kaart op vastliep. Liever honderdtachtig markers die blijven
 * staan dan vijftig die bij elke beweging opnieuw worden gebouwd.
 */
const STANDAARD: Required<GroepeerOpties> = {
  minimumVoorCluster: 10,
  marge: 0.3,
  fijnheid: 3,
};

/**
 * De vakmaat voor een zoomniveau, afgerond op machten van twee.
 *
 * Dit is de kern van de stabiliteit. De maat hangt alleen af van hóé ver je
 * bent ingezoomd, niet van wáár je kijkt. Schuif je de kaart, dan blijven de
 * vakgrenzen op precies dezelfde plaats liggen.
 */
export function vakMaat(latitudeDelta: number, fijnheid: number): number {
  const veilig = Math.max(latitudeDelta, 1e-6);
  // Afronden op stappen van twee zoomniveaus. Elke stap is een moment waarop
  // het rooster verspringt en dus élke marker wordt vervangen — het enige
  // gewissel dat we niet kunnen wegnemen. Door ze te halveren halveren we ook
  // hoe vaak dat gebeurt bij doorzoomen.
  const niveau = 2 * Math.round(Math.log2(360 / veilig) / 2) + fijnheid;
  return 360 / Math.pow(2, Math.min(Math.max(niveau, 0), 30));
}

export function groepeer<T extends Punt>(
  punten: T[],
  gebied: Gebied | null,
  sleutelVan: (punt: T) => string,
  opties: GroepeerOpties = {}
): Groep<T>[] {
  const instellingen = { ...STANDAARD, ...opties };
  if (punten.length === 0) return [];

  // Zonder bekend beeld kunnen we niets afsnijden; dan maar alles, zodat er
  // nooit per ongeluk een lege kaart staat.
  if (!gebied) return punten.map(p => enkel(p, sleutelVan));

  return verdeel(punten, gebied, sleutelVan, instellingen);
}

function verdeel<T extends Punt>(
  punten: T[],
  gebied: Gebied,
  sleutelVan: (punt: T) => string,
  { minimumVoorCluster, marge, fijnheid }: Required<GroepeerOpties>
): Groep<T>[] {
  const maat = vakMaat(gebied.latitudeDelta, fijnheid);

  // Álle punten indelen, niet alleen die in beeld. Anders zou het getal in een
  // bolletje veranderen zodra je de kaart verschuift, omdat er dan leden
  // buiten beeld wegvallen.
  const vakken = new Map<string, T[]>();
  for (const punt of punten) {
    const rij = Math.floor(punt.latitude / maat);
    const kolom = Math.floor(punt.longitude / maat);
    const sleutel = `${rij}:${kolom}`;
    const bestaand = vakken.get(sleutel);
    if (bestaand) bestaand.push(punt);
    else vakken.set(sleutel, [punt]);
  }

  const halveHoogte = (gebied.latitudeDelta / 2) * (1 + marge);
  const halveBreedte = (gebied.longitudeDelta / 2) * (1 + marge);
  const inBeeld = (lat: number, lng: number) =>
    Math.abs(lat - gebied.latitude) <= halveHoogte &&
    Math.abs(lng - gebied.longitude) <= halveBreedte;

  const groepen: Groep<T>[] = [];

  for (const [vaksleutel, leden] of vakken) {
    if (leden.length < minimumVoorCluster) {
      // Te weinig om samen te vatten: gewone pins, elk met hun eigen sleutel.
      for (const lid of leden) {
        if (inBeeld(lid.latitude, lid.longitude)) groepen.push(enkel(lid, sleutelVan));
      }
      continue;
    }

    let somLat = 0;
    let somLng = 0;
    for (const lid of leden) {
      somLat += lid.latitude;
      somLng += lid.longitude;
    }
    const lat = somLat / leden.length;
    const lng = somLng / leden.length;
    if (!inBeeld(lat, lng)) continue;

    groepen.push({
      // Geen aantal in de sleutel: dat verandert niet meer zolang je op
      // hetzelfde zoomniveau blijft, dus de marker blijft gewoon staan.
      sleutel: `cluster:${maat.toExponential(4)}:${vaksleutel}`,
      latitude: lat,
      longitude: lng,
      leden,
    });
  }

  return groepen;
}

function enkel<T extends Punt>(punt: T, sleutelVan: (punt: T) => string): Groep<T> {
  return {
    sleutel: sleutelVan(punt),
    latitude: punt.latitude,
    longitude: punt.longitude,
    leden: [punt],
  };
}

/**
 * Het gebied dat precies om een groep punten heen past, met wat lucht eromheen.
 * Gebruikt om op een cluster in te zoomen als je erop tikt.
 */
export function gebiedOm(punten: Punt[], minimaleDelta = 0.004): Gebied | null {
  if (punten.length === 0) return null;

  let minLat = punten[0].latitude;
  let maxLat = punten[0].latitude;
  let minLng = punten[0].longitude;
  let maxLng = punten[0].longitude;

  for (const p of punten) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLng) minLng = p.longitude;
    if (p.longitude > maxLng) maxLng = p.longitude;
  }

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.6, minimaleDelta),
    longitudeDelta: Math.max((maxLng - minLng) * 1.6, minimaleDelta),
  };
}
