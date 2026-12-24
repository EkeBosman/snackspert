import { Restaurant } from '../types';
import { afstandKm } from './afstand';

/** Een zaak waarvan we zeker weten dat hij op de kaart staat. */
export type ZaakMetPlek = Restaurant & { latitude: number; longitude: number };

export interface Halte {
  zaak: ZaakMetPlek;
  /** Loopafstand vanaf de vorige halte, in kilometers. De eerste is 0. */
  vanafVorigeKm: number;
}

export interface Foodwalk {
  haltes: Halte[];
  /** Alles bij elkaar opgeteld, van halte naar halte. */
  totaalKm: number;
  /** Ruwe schatting in minuten, lopen, zonder de tijd binnen. */
  loopMinuten: number;
}

export interface FoodwalkOpties {
  zaken: Restaurant[];
  start: { latitude: number; longitude: number };
  /** Hoeveel zaken de wandeling telt. Vier of vijf werkt het prettigst. */
  aantal?: number;
  /** Hoe ver de eerste halte van het startpunt mag liggen. */
  straalKm?: number;
  /** Hoe ver twee opeenvolgende haltes uit elkaar mogen liggen. */
  stapKm?: number;
  /** De hele wandeling hoogstens zo lang. */
  maxKm?: number;
  /**
   * Toevalsgenerator. Injecteerbaar zodat tests dezelfde wandeling krijgen,
   * en zodat "nog een keer" in de app telkens iets anders oplevert.
   */
  toeval?: () => number;
}

/** Een rustige wandelaar die ook oversteekt en zoekt: 4 km/u. */
const KM_PER_UUR = 4;

/** Hoeveel kandidaten er per stap in de loting zitten. */
const LOTING = 5;

export const STRAAL_KM = 1.2;
export const STAP_KM = 0.8;

/**
 * Hoe ver we hoogstens laten lopen: ongeveer een uur, op 4 km/u.
 *
 * Niet om de wandeling kort te houden, maar om hem een wandeling te laten
 * blijven. Wie vijf zaken wil zien die anderhalve kilometer uit elkaar liggen,
 * is een halve dag onderweg.
 */
export const MAX_KM = 4;

/**
 * Hoe ruim we zoeken, van dichtbij naar verder weg.
 *
 * In Amsterdam liggen er 292 zaken en is de eerste trede altijd raak. In
 * Antwerpen staan er acht en in New York vijftien, verspreid over de stad —
 * daar gaf die eerste trede "hier valt niet te wandelen", terwijl het juist
 * steden zijn waar je graag een rondje loopt.
 *
 * Gemeten op de echte lijst: met 2,5 km gaat Antwerpen van vijf naar acht van
 * de acht, en New York van drie naar dertien van de vijftien. Verder oprekken
 * levert nauwelijks meer op, dus daar houdt het op.
 */
export const TREDES: Array<{ straalKm: number; stapKm: number }> = [
  { straalKm: STRAAL_KM, stapKm: STAP_KM },
  { straalKm: 2.5, stapKm: 1.5 },
  { straalKm: 4, stapKm: 2 },
];

/*
 * Het lag voor de hand om de grens van vier kilometer mee te laten groeien met
 * de tredes: hoe minder zaken in de buurt, hoe meer lopen toegestaan. Gemeten
 * blijkt dat niets op te leveren. Gent, Napoli, Haarlem en Milano geven met
 * acht kilometer precies dezelfde wandelingen als met vier — daar is niet de
 * totale afstand de beperking, maar de afstand tussen twee opeenvolgende
 * zaken. Het enige wat het opleverde waren marsen van anderhalf uur vanuit
 * Amstelveen en Nijkerkerveen. Wat die steden wél redt is het terugvallen op
 * minder haltes, hieronder.
 */

/** Minder dan dit is geen wandeling. */
export const MINIMUM_HALTES = 3;

export function heeftPlek(r: Restaurant): r is ZaakMetPlek {
  return typeof r.latitude === 'number' && typeof r.longitude === 'number';
}

/**
 * Stelt een foodwalk samen: een handvol zaken die je achter elkaar kunt
 * aflopen.
 *
 * Drie dingen maken het verschil tussen een route en een lijstje:
 *
 *  - Variatie. Vijf kebabzaken achter elkaar is geen foodwalk. Een zaak met
 *    een nog ongebruikte categorie gaat voor.
 *  - Korte stappen. Elke volgende halte ligt binnen stapKm van de vorige, niet
 *    binnen straalKm van het startpunt; anders loop je kriskras heen en weer.
 *  - Toeval. Zonder dat krijgt iedereen in Amsterdam dezelfde vijf zaken, en
 *    levert "nog een keer" niets nieuws op.
 *
 * Geeft null als er te weinig zaken in de buurt liggen. Dat is geen fout maar
 * het eerlijke antwoord: in een dorp met twee snackbars valt niets te wandelen.
 */
/**
 * Zoekt een wandeling, eerst dichtbij en daarna ruimer.
 *
 * Dit is wat het scherm gebruikt. Een rondje van een kwartier in de buurt is
 * altijd leuker dan een tocht door de hele stad, dus die krijgt voorrang; pas
 * als er niets dichtbij ligt, lopen we verder.
 */
export function maakFoodwalk(opties: FoodwalkOpties): Foodwalk | null {
  // Wie zelf een straal meegeeft, wil die straal — dan niet uitlopen.
  if (opties.straalKm !== undefined) return maakFoodwalkPoging(opties);

  const gevraagd = opties.aantal ?? 5;
  for (let hoeveel = gevraagd; hoeveel >= MINIMUM_HALTES; hoeveel--) {
    for (const trede of TREDES) {
      const walk = maakFoodwalkPoging({ ...opties, ...trede, aantal: hoeveel });
      if (walk) return walk;
    }
  }
  return null;
}

/** Eén poging met een vaste straal. Losse functie zodat de tests hem kunnen vastpinnen. */
export function maakFoodwalkPoging(opties: FoodwalkOpties): Foodwalk | null {
  const {
    zaken,
    start,
    aantal = 5,
    straalKm = STRAAL_KM,
    stapKm = STAP_KM,
    maxKm = MAX_KM,
    toeval = Math.random,
  } = opties;

  const kandidaten = zaken.filter(heeftPlek);
  const binnenStraal = kandidaten.filter(
    z => afstandKm(start.latitude, start.longitude, z.latitude, z.longitude) <= straalKm
  );
  if (binnenStraal.length < aantal) return null;

  const haltes: Halte[] = [];
  const gebruikteSlugs = new Set<string>();
  const gebruikteCategorieen = new Set<string>();

  // De eerste halte: de dichtstbijzijnde zaken zijn het prettigst om bij te
  // beginnen, maar niet altijd dezelfde. Daarom loten uit de dichtste paar.
  const opAfstand = [...binnenStraal].sort(
    (a, b) =>
      afstandKm(start.latitude, start.longitude, a.latitude, a.longitude) -
      afstandKm(start.latitude, start.longitude, b.latitude, b.longitude)
  );
  const eerste = kiesUit(opAfstand.slice(0, LOTING), toeval);
  if (!eerste) return null;

  haltes.push({ zaak: eerste, vanafVorigeKm: 0 });
  onthoud(eerste, gebruikteSlugs, gebruikteCategorieen);

  while (haltes.length < aantal) {
    const vorige = haltes[haltes.length - 1].zaak;

    const bereikbaar = binnenStraal.filter(
      z =>
        !gebruikteSlugs.has(z.slug) &&
        afstandKm(vorige.latitude, vorige.longitude, z.latitude, z.longitude) <= stapKm
    );
    if (bereikbaar.length === 0) break;

    // Nieuwe keuken gaat voor. Is die er niet, dan de rest — liever een
    // herhaling dan een wandeling die halverwege ophoudt.
    const nieuweKeuken = bereikbaar.filter(
      z => z.categorieen.some(c => !gebruikteCategorieen.has(c))
    );
    const pool = nieuweKeuken.length > 0 ? nieuweKeuken : bereikbaar;

    // Binnen de pool: dichtbij en goed beoordeeld bovenaan, en dan loten.
    const gesorteerd = [...pool].sort((a, b) => {
      const dA = afstandKm(vorige.latitude, vorige.longitude, a.latitude, a.longitude);
      const dB = afstandKm(vorige.latitude, vorige.longitude, b.latitude, b.longitude);
      return dA - dB - (a.sterren - b.sterren) * 0.1;
    });
    const volgende = kiesUit(gesorteerd.slice(0, LOTING), toeval);
    if (!volgende) break;

    const erbij = afstandKm(
      vorige.latitude,
      vorige.longitude,
      volgende.latitude,
      volgende.longitude
    );

    // Op is op. Liever vier zaken binnen het uur dan vijf met een half uur
    // extra lopen; onder de drie houden we de stap er wel bij, want twee
    // zaken is geen wandeling.
    const totNu = haltes.reduce((som, h) => som + h.vanafVorigeKm, 0);
    if (totNu + erbij > maxKm && haltes.length >= MINIMUM_HALTES) break;

    haltes.push({ zaak: volgende, vanafVorigeKm: erbij });
    onthoud(volgende, gebruikteSlugs, gebruikteCategorieen);
  }

  // Twee zaken is geen wandeling. Liever niets teruggeven dan iets magers.
  if (haltes.length < MINIMUM_HALTES) return null;

  const totaalKm = haltes.reduce((som, h) => som + h.vanafVorigeKm, 0);
  return {
    haltes,
    totaalKm,
    loopMinuten: Math.round((totaalKm / KM_PER_UUR) * 60),
  };
}

function onthoud(z: ZaakMetPlek, slugs: Set<string>, categorieen: Set<string>): void {
  slugs.add(z.slug);
  for (const c of z.categorieen) categorieen.add(c);
}

function kiesUit<T>(rij: T[], toeval: () => number): T | undefined {
  if (rij.length === 0) return undefined;
  return rij[Math.min(rij.length - 1, Math.floor(toeval() * rij.length))];
}

/** Hoeveel verschillende keukens de wandeling langsgaat. */
export function aantalKeukens(walk: Foodwalk): number {
  const set = new Set<string>();
  for (const h of walk.haltes) for (const c of h.zaak.categorieen) set.add(c);
  return set.size;
}

export interface Vak {
  breedte: number;
  hoogte: number;
}

export interface Kaartgebied {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

/**
 * Het kaartbeeld waarin de hele route past.
 *
 * Zelf uitgerekend in plaats van met fitToCoordinates, omdat dat een native
 * functie is: hij moet op het juiste moment draaien, na het uitmeten van het
 * vak, en dat ging twee keer mis zonder dat ik het hier kon zien. Deze som is
 * wél te testen.
 *
 * De kern is dat een kaart niet zomaar een vierkant raster is. Op een
 * mercatorkaart beslaat een graad lengte altijd evenveel beeldpunten, maar een
 * graad breedte wordt breder naarmate je noordelijker komt — op onze
 * breedtegraad ruim anderhalf keer zoveel. Daarom:
 *
 *   beeldpunten per graad breedte = beeldpunten per graad lengte / cos(φ)
 *
 * Uitgeschreven naar de hoogte en de breedte van het vak levert dat één vaste
 * verhouding op tussen de twee deltas. Houden we ons daar niet aan, dan kiest
 * de kaart zelf een zoomniveau en snijdt hij de rest eraf — precies wat er
 * gebeurde.
 */
export function kaartGebied(
  punten: Array<{ latitude: number; longitude: number }>,
  vak: Vak,
  marge = 1.3
): Kaartgebied {
  const lats = punten.map(p => p.latitude);
  const lngs = punten.map(p => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);

  const latitude = (minLat + maxLat) / 2;
  const longitude = (minLng + maxLng) / 2;

  // Ondergrens zodat één zaak, of twee die naast elkaar liggen, niet tot in
  // de stoeptegels wordt ingezoomd.
  const MINIMUM = 0.004;
  const nodigLat = Math.max(MINIMUM, (maxLat - minLat) * marge);
  const nodigLng = Math.max(MINIMUM, (maxLng - minLng) * marge);

  const cos = Math.max(0.01, Math.cos((latitude * Math.PI) / 180));
  const verhouding = vak.breedte / vak.hoogte;

  // Groot genoeg voor allebei, en in de verhouding die het vak afdwingt.
  const latitudeDelta = Math.max(nodigLat, (nodigLng * cos) / verhouding);
  const longitudeDelta = (verhouding * latitudeDelta) / cos;

  return { latitude, longitude, latitudeDelta, longitudeDelta };
}

/** Valt dit punt binnen het beeld? Gebruikt door de tests. */
export function ligtInGebied(
  punt: { latitude: number; longitude: number },
  gebied: Kaartgebied
): boolean {
  return (
    Math.abs(punt.latitude - gebied.latitude) <= gebied.latitudeDelta / 2 &&
    Math.abs(punt.longitude - gebied.longitude) <= gebied.longitudeDelta / 2
  );
}
