/**
 * Pins groeperen zodat de kaart er niet honderden tegelijk hoeft te tekenen.
 *
 * Waarom dit bestaat: de kaart tekende alle ~770 pins, altijd, ook die ver
 * buiten beeld. Elke pin is een eigen view die react-native-maps omzet naar
 * een afbeelding, en dat tabblad blijft in leven terwijl je in de lijst zit.
 * Op toestellen met weinig vrij geheugen leverde dat haperingen van seconden.
 *
 * Twee dingen gebeuren hier. Eerst valt alles buiten beeld af. Blijft er dan
 * nog te veel over, dan worden pins die dicht bij elkaar liggen samengevat tot
 * één bolletje met een aantal — zoals je in Amsterdam wilt.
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
  /** Stabiele sleutel voor React. */
  sleutel: string;
  /** Waar het bolletje of de pin komt te staan. */
  latitude: number;
  longitude: number;
  /** Eén lid betekent een gewone pin; meer leden een cluster. */
  leden: T[];
}

export interface GroepeerOpties {
  /**
   * Boven dit aantal in beeld wordt er geclusterd. Daaronder krijgt elke zaak
   * zijn eigen pin, want dan voegt samenvatten niets toe.
   */
  maxPins?: number;
  /**
   * Hoeveel ruimte er buiten beeld meedoet, als deel van het beeld. Met 0.5
   * laden pins een half scherm vooruit, zodat ze er bij het schuiven al staan
   * in plaats van zichtbaar in te ploppen.
   */
  marge?: number;
  /** In hoeveel vakken het beeld wordt verdeeld bij het clusteren. */
  vakken?: number;
}

const STANDAARD: Required<GroepeerOpties> = {
  maxPins: 80,
  marge: 0.5,
  vakken: 9,
};

/**
 * Verdeelt punten over groepen, afgestemd op wat er in beeld is.
 *
 * Zuiver: geen kaart, geen React, alleen invoer en uitvoer. Daardoor te testen
 * zonder toestel.
 */
export function groepeer<T extends Punt>(
  punten: T[],
  gebied: Gebied | null,
  sleutelVan: (punt: T) => string,
  opties: GroepeerOpties = {}
): Groep<T>[] {
  const { maxPins, marge, vakken } = { ...STANDAARD, ...opties };

  if (punten.length === 0) return [];

  // Zonder bekend beeld kunnen we niets afsnijden; dan maar alles, zodat er
  // nooit per ongeluk een lege kaart staat.
  if (!gebied) {
    return punten.map(p => enkel(p, sleutelVan));
  }

  const halveHoogte = (gebied.latitudeDelta / 2) * (1 + marge);
  const halveBreedte = (gebied.longitudeDelta / 2) * (1 + marge);

  const inBeeld = punten.filter(
    p =>
      Math.abs(p.latitude - gebied.latitude) <= halveHoogte &&
      Math.abs(p.longitude - gebied.longitude) <= halveBreedte
  );

  if (inBeeld.length === 0) return [];
  if (inBeeld.length <= maxPins) {
    return inBeeld.map(p => enkel(p, sleutelVan));
  }

  // Clusteren: het beeld in vakken verdelen en alles per vak samenvatten.
  // De vakmaat volgt het zoomniveau, dus bij uitzoomen worden het grotere
  // groepen en bij inzoomen vallen ze vanzelf weer uiteen.
  const vakHoogte = gebied.latitudeDelta / vakken;
  const vakBreedte = gebied.longitudeDelta / vakken;

  const emmers = new Map<string, T[]>();
  for (const punt of inBeeld) {
    const rij = Math.floor(punt.latitude / vakHoogte);
    const kolom = Math.floor(punt.longitude / vakBreedte);
    const sleutel = `${rij}:${kolom}`;
    const bestaand = emmers.get(sleutel);
    if (bestaand) bestaand.push(punt);
    else emmers.set(sleutel, [punt]);
  }

  const groepen: Groep<T>[] = [];
  for (const [vaksleutel, leden] of emmers) {
    if (leden.length === 1) {
      groepen.push(enkel(leden[0], sleutelVan));
      continue;
    }
    // Het bolletje komt op het gemiddelde van zijn leden te staan, niet in het
    // midden van het vak: dat ligt dichter bij waar de zaken werkelijk zijn.
    let somLat = 0;
    let somLng = 0;
    for (const lid of leden) {
      somLat += lid.latitude;
      somLng += lid.longitude;
    }
    groepen.push({
      sleutel: `cluster:${vaksleutel}:${leden.length}`,
      latitude: somLat / leden.length,
      longitude: somLng / leden.length,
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
