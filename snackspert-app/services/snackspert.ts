import { fetchMetTimeout } from './api';
import { splitsAdres } from './lijst';
import { Restaurant } from '../types';
import { slugId } from '../utils/id';

/**
 * Het endpoint op snackspert.nl met alles wat de app nodig heeft.
 *
 * Hiervoor haalde de app bij een eerste start zo'n 795 pagina's op, goed voor
 * 35 MB: de lijst, één gefilterde pagina per categorie, en een recensiepagina
 * per restaurant om er de sterren uit te tellen. Dat laatste was verreweg het
 * zwaarste, en het was de reden dat de hosting na de lancering een blokkade
 * opwierp.
 *
 * Nu is het één aanvraag van een paar honderd kilobyte.
 *
 * De recensieteksten zitten er bewust NIET in. Die worden opgehaald op het
 * moment dat iemand een recensie opent, en daarna onthouden. Zo levert één
 * aanvraag wel de feiten op, maar niet het hele schrijfwerk.
 */

const ENDPOINT = 'https://snackspert.nl/wp-json/snackspert/v1/app';
const TIMEOUT = 15000;
/**
 * Wachttijden tussen de pogingen, oplopend.
 *
 * Zo afgesproken met de beheerder van de site: een blokkade of een drukke
 * server is meestal binnen een halve minuut over, en met oplopende pauzes
 * blijft de app niet staan duwen terwijl het mis is.
 */
const WACHTTIJDEN_MS = [2000, 5000, 15000];

/** Hoe een restaurant uit het endpoint eruitziet. */
export interface AppRestaurant {
  slug: string;
  titel: string;
  link: string;
  adres: string;
  foto: string;
  lat: number;
  lng: number;
  sterren: number;
  categorieen: string[];
  dieten: string[];
  /** Publicatiedatum. Optioneel: oudere versies van het endpoint hebben hem niet. */
  datum?: string;
}

/**
 * De labels die bij de slugs horen.
 *
 * Het endpoint geeft slugs; de app toont labels. Die staan hier in plaats van
 * dat we er een tweede aanvraag voor doen — ze zijn nagemeten tegen de
 * filterbalk op /restaurants/ en komen daar één op één mee overeen.
 */
export const CATEGORIE_LABELS: Record<string, string> = {
  'aziatisch': 'Aziatisch',
  'bakker': 'Bakker',
  'borrel': 'Borrel',
  'broodjes': 'Broodjes',
  'frietpatat': 'Frietpatat',
  'grieks': 'Grieks',
  'hamburger': 'Hamburger',
  'hotdogs': 'Hotdogs',
  'italiaans': 'Italiaans',
  'kroket': 'Kroket',
  'mexicaans': 'Mexicaans',
  'midden-oosters': 'Midden-Oosters',
  'overig': 'Overig',
  'pizza': 'Pizza',
  'shoarma-doner': 'Shoarma/döner',
  'snackbar': 'Snackbar',
  'spaans': 'Spaans',
  'spareribs': 'Spareribs',
  'wraps': 'Wraps',
};

export const DIEET_LABELS: Record<string, string> = {
  vega: 'Vega',
  vegan: 'Vegan',
};

/** "5 sterren" is een beoordeling, geen keuken; die hoort bij het sterrenfilter. */
const VIJF_STERREN = '5-sterren';

/** Een onbekende slug toch leesbaar tonen, mocht er ooit een categorie bijkomen. */
function labelVoor(slug: string, kaart: Record<string, string>): string {
  return (
    kaart[slug] ??
    slug.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())
  );
}

function sterrenTekst(sterren: number): string {
  const volle = Math.floor(sterren);
  return '⭐'.repeat(volle) + (sterren % 1 !== 0 ? '½' : '');
}

export interface AppData {
  restaurants: Restaurant[];
  categorieen: string[];
  dieten: string[];
}

/**
 * Haal alles op in één aanvraag.
 *
 * Gooit een fout als het endpoint er niet is of iets onverwachts teruggeeft;
 * de aanroeper valt dan terug op de oude route.
 */
/**
 * Mag een mislukte poging opnieuw?
 *
 * Een time-out of een wegvallende verbinding (status null) is meestal tijdelijk
 * en een tweede poging lost het op. Een 404 of een 403 niet: die krijg je de
 * volgende keer net zo goed, en dan is doorproberen alleen maar last voor de
 * site.
 */
export function magOpnieuw(status: number | null): boolean {
  if (status === null) return true;          // time-out of geen verbinding
  return status >= 500 && status < 600;      // serverfout: kan zo over zijn
}

/**
 * Haalt alles op bij het endpoint, met een paar pogingen.
 *
 * Die pogingen zijn er niet voor de netheid. Geeft dit op, dan valt de app
 * terug op de oude route, en die doet honderden losse aanvragen bij de site.
 * Eén haperende verbinding op één telefoon zou je hoster dus een stortvloed
 * opleveren — en onzichtbaar, want de gebruiker merkt er niets van.
 *
 * Daarom: liever drie keer rustig proberen dan één keer opgeven.
 */
/**
 * Wat een ophaalpoging oplevert.
 *
 * "ongewijzigd" is het goedkoopste antwoord dat er bestaat: de server zegt dan
 * met 304 en nul bytes dat er sinds ons vorige bezoek niets is veranderd. Dat
 * scheelt bij elke start zo'n 290 kB, voor elke gebruiker, en het scheelt de
 * site evenveel.
 */
export type AppDataResultaat =
  | { ongewijzigd: true }
  | { ongewijzigd: false; data: AppData; gewijzigdOp: string | null };

export async function fetchAppData(sinds?: string | null): Promise<AppDataResultaat> {
  let laatsteFout: unknown = new Error('Endpoint niet bereikbaar');

  for (let poging = 0; poging <= WACHTTIJDEN_MS.length; poging++) {
    let status: number | null = null;
    try {
      const resp = await fetchMetTimeout(
        ENDPOINT,
        TIMEOUT,
        undefined,
        sinds ? { 'If-Modified-Since': sinds } : undefined
      );
      status = resp.status;

      // 304: niets veranderd. Geen body, niets om te verwerken, cache klopt nog.
      if (resp.status === 304) return { ongewijzigd: true };

      if (!resp.ok) throw new Error(`Endpoint gaf ${resp.status}`);

      const ruw = await resp.json();
      // Vanaf hier is het geen netwerkkwestie meer: een antwoord dat niet
      // klopt, klopt bij een tweede poging ook niet.
      return {
        ongewijzigd: false,
        data: mapAppData(Array.isArray(ruw) ? ruw : ruw?.data),
        gewijzigdOp: resp.headers?.get?.('last-modified') ?? null,
      };
    } catch (e) {
      laatsteFout = e;
      if (status !== null && !magOpnieuw(status)) break;
      const wachten = WACHTTIJDEN_MS[poging];
      if (wachten === undefined) break;
      await new Promise(r => setTimeout(r, wachten));
    }
  }

  throw laatsteFout;
}

/** Waar WordPress zelf de restaurants opsomt, met hun publicatiedatum. */
const DATUM_URL = 'https://snackspert.nl/wp-json/wp/v2/restaurant';
/** WordPress weigert meer dan 100 per keer; daarboven antwoordt hij met 400. */
export const DATUM_PER_PAGINA = 100;
/** Ruim boven de acht pagina's die nu nodig zijn, zodat groei meekan. */
export const DATUM_MAX_PAGINAS = 15;
/** Hooguit eens per dag kijken of er restaurants bij zijn gekomen. */
export const DATUM_PEILING_MS = 24 * 60 * 60 * 1000;

/**
 * Hoeveel pagina's datums er opgehaald moeten worden. 0 betekent: niets doen.
 *
 * Dit is de hele afweging over hoeveel verkeer de site hiervan krijgt, daarom
 * staat het apart en niet verstopt in een scherm:
 *
 * - Weten we ze allemaal al, dan niets.
 * - Weten we er bijna geen, dan alles (de eerste keer).
 * - Weten we het grootste deel, dan hooguit eens per dag de nieuwste pagina.
 *
 * Die dagpauze is er omdat een paar restaurants niet in de WordPress-lijst
 * staan. Die krijgen dus nooit een datum, en zonder pauze zou de app daaruit
 * elke start opnieuw afleiden dat er nog werk te doen is.
 */
export function datumPaginas(opties: {
  totaal: number;
  bekend: number;
  gepeildOp: number;
  nu: number;
}): number {
  const { totaal, bekend, gepeildOp, nu } = opties;
  if (totaal === 0 || bekend >= totaal) return 0;
  if (bekend <= DATUM_PER_PAGINA) return DATUM_MAX_PAGINAS;
  if (nu - gepeildOp < DATUM_PEILING_MS) return 0;
  return 1;
}

/**
 * Haalt op wanneer elk restaurant is toegevoegd, zodat de lijst op "nieuwste"
 * kan sorteren.
 *
 * Dit is een apart ritje omdat het endpoint zelf geen datum meestuurt. Het is
 * bewust zuinig: alleen `slug` en `date`, zo'n 4 kB per pagina. Vraagt de site
 * er ooit zelf een datum bij, dan is dit niet meer nodig en wordt het niet meer
 * aangeroepen.
 *
 * `maxPaginas` is 1 bij het bijwerken (alleen de nieuwste honderd, want alleen
 * daar kan iets bij gekomen zijn) en hoger als we nog niets weten.
 *
 * Faalt dit, dan geeft het terug wat het tot dan toe had. Een lijst zonder
 * datums is geen storing: de app sorteert dan op naam.
 */
export async function fetchDatums(
  maxPaginas: number,
  signal?: AbortSignal
): Promise<Map<string, string>> {
  const perSlug = new Map<string, string>();

  for (let pagina = 1; pagina <= maxPaginas; pagina++) {
    const url =
      `${DATUM_URL}?per_page=${DATUM_PER_PAGINA}&page=${pagina}` +
      `&orderby=date&order=desc&_fields=slug,date`;

    let rij: unknown;
    try {
      const resp = await fetchMetTimeout(url, TIMEOUT, signal);
      // Voorbij de laatste pagina antwoordt WordPress met 400. Dat is het
      // einde van de lijst, geen fout.
      if (!resp.ok) break;
      rij = await resp.json();
    } catch {
      break;
    }

    if (!Array.isArray(rij) || rij.length === 0) break;

    for (const r of rij) {
      const slug = typeof r?.slug === 'string' ? r.slug : '';
      const datum = typeof r?.date === 'string' ? r.date : '';
      if (slug && datum) perSlug.set(slug, datum);
    }

    // Een niet-volle pagina betekent dat dit de laatste was.
    if (rij.length < DATUM_PER_PAGINA) break;
  }

  return perSlug;
}

/**
 * Zet het antwoord van het endpoint om naar wat de app gebruikt.
 *
 * Apart van het ophalen, zodat dit tegen het echte antwoord te testen is
 * zonder netwerk — zie scripts/test-endpoint.ts.
 */
export function mapAppData(lijst: AppRestaurant[] | undefined): AppData {
  // Een handvol regels is geen geldig antwoord: dan is er iets mis en willen
  // we liever de oude route dan een app met vijf restaurants.
  if (!Array.isArray(lijst) || lijst.length < 100) {
    throw new Error(`Endpoint gaf ${Array.isArray(lijst) ? lijst.length : 'geen'} restaurants`);
  }

  const restaurants: Restaurant[] = [];
  const categorieen = new Set<string>();
  const dieten = new Set<string>();

  for (const r of lijst) {
    if (!r?.slug) continue;

    const eigenCategorieen: string[] = [];
    for (const slug of r.categorieen ?? []) {
      if (slug === VIJF_STERREN) continue;
      const label = labelVoor(slug, CATEGORIE_LABELS);
      eigenCategorieen.push(label);
      categorieen.add(label);
    }

    const eigenDieten: string[] = [];
    for (const slug of r.dieten ?? []) {
      const label = labelVoor(slug, DIEET_LABELS);
      eigenDieten.push(label);
      dieten.add(label);
    }

    const { stad, land } = splitsAdres(r.adres ?? '');
    const sterren = typeof r.sterren === 'number' ? r.sterren : 0;

    restaurants.push({
      id: slugId(r.slug),
      naam: r.titel ?? '',
      slug: r.slug,
      adres: r.adres ?? '',
      stad,
      land,
      // De recensie komt pas als iemand hem opent.
      tekst: '',
      sterren,
      sterrenTekst: sterren > 0 ? sterrenTekst(sterren) : '',
      afbeeldingUrl: r.foto ?? '',
      paginaUrl: r.link ?? '',
      categorieen: eigenCategorieen,
      dieten: eigenDieten,
      latitude: typeof r.lat === 'number' && r.lat !== 0 ? r.lat : null,
      longitude: typeof r.lng === 'number' && r.lng !== 0 ? r.lng : null,
      datum: typeof r.datum === 'string' && r.datum.trim() !== '' ? r.datum : null,
    });
  }

  return {
    restaurants,
    categorieen: Array.from(categorieen).sort((a, b) => a.localeCompare(b, 'nl')),
    dieten: Array.from(dieten).sort((a, b) => a.localeCompare(b, 'nl')),
  };
}

