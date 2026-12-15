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
const TIMEOUT = 20000;

/** Hoe een restaurant uit het endpoint eruitziet. */
interface AppRestaurant {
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
export async function fetchAppData(): Promise<AppData> {
  const resp = await fetchMetTimeout(ENDPOINT, TIMEOUT);
  if (!resp.ok) throw new Error(`Endpoint gaf ${resp.status}`);

  const ruw = await resp.json();
  return mapAppData(Array.isArray(ruw) ? ruw : ruw?.data);
}

/** Waar WordPress zelf de restaurants opsomt, met hun publicatiedatum. */
const DATUM_URL = 'https://snackspert.nl/wp-json/wp/v2/restaurant';
/** WordPress weigert meer dan 100 per keer; daarboven antwoordt hij met 400. */
const DATUM_PER_PAGINA = 100;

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
