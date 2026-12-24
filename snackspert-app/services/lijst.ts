import he from 'he';
import { fetchMetTimeout } from './api';

/**
 * De overzichtspagina /restaurants/ als databron.
 *
 * Waarom: de WordPress REST API levert van een restaurant alleen naam, slug en
 * link. Het veld `content` is leeg en `acf` ook, en de categorie-taxonomie
 * bestaat niet in de API. De overzichtspagina daarentegen geeft per restaurant
 * het volledige adres (inclusief land) en de foto, en laat zich filteren met
 * ?_category= en ?_diet=. Met `_per_page` kunnen alle 761 in één keer mee.
 *
 * Daarmee komt alles wat de kaart, de lijst en de filters nodig hebben uit een
 * kleine twintig verzoeken, in plaats van 761 losse recensiepagina's. Alleen de
 * sterren staan nergens anders dan in de recensie zelf; die vult de app op de
 * achtergrond bij (zie RestaurantContext).
 */

const BASE_URL = 'https://snackspert.nl';
const LIJST_URL = `${BASE_URL}/restaurants/`;

// Eén verzoek mag de hele collectie teruggeven; ruim boven het huidige aantal
// zodat nieuwe recensies er vanzelf in blijven passen.
// Alles in één antwoord opvragen werkte in de proef, maar niet in het echt: de
// server deed er te lang over en gaf een 504 terug (gezien in Sentry, bij een
// echte gebruiker). Dat was meteen de eerste aanvraag die de app doet, dus die
// zag alleen een foutmelding.
//
// Daarom vragen we nu een hanteerbaar aantal per keer en halen we de rest in
// losse pagina's erbij — iets meer verzoeken, maar elk verzoek is klein genoeg
// om te voltooien. haalVolledigeLijst() controleert alsnog of het compleet is.
const ALLES_PER_PAGINA = 200;

// Een pagina van 200 is klein genoeg om snel te komen. Dertig seconden was
// ingesteld toen we alles in één keer opvroegen; met drie pogingen erachter
// staat een gebruiker dan anderhalve minuut naar een laadscherm te kijken.
const LIJST_TIMEOUT = 15000;

/** De categorie die eigenlijk een beoordeling is: die hoort bij het sterrenfilter. */
const VIJF_STERREN_SLUG = '5-sterren';

export interface LijstItem {
  slug: string;
  naam: string;
  adres: string;
  stad: string;
  land: string;
  afbeeldingUrl: string;
  paginaUrl: string;
}

export interface TermOptie {
  slug: string;
  label: string;
}

export interface SiteIndex {
  items: LijstItem[];
  /** Coördinaten per slug, uit de kaartdata op dezelfde pagina. */
  coords: Map<string, { lat: number; lng: number }>;
  categorieen: TermOptie[];
  dieten: TermOptie[];
}

export type TermParam = '_category' | '_diet';

/** De slug van de categorie die eigenlijk een beoordeling is. */
export const VIJF_STERREN = VIJF_STERREN_SLUG;

/* ───────────────────────── HTML uitlezen ───────────────────────── */

/**
 * Knip het blok met de resultaten uit de pagina.
 *
 * Met indexOf in plaats van een regex: de pagina is met alle restaurants erop
 * honderden kilobytes groot, en daar wil je geen `[\s\S]*?` over laten lopen.
 */
export function resultaatBlok(html: string): string {
  const start = html.indexOf('facetwp-template');
  if (start < 0) return html;
  const vanaf = html.indexOf('>', start);
  if (vanaf < 0) return html;

  // Het blok eindigt waar de pager of het volgende facet begint.
  const einde = ['facetwp-pager', 'facetwp-facet', '<footer']
    .map(m => html.indexOf(m, vanaf))
    .filter(i => i > vanaf)
    .reduce((a, b) => Math.min(a, b), html.length);

  return html.slice(vanaf + 1, einde);
}

/**
 * Splits een adres in stad en land.
 *
 * Een Nederlands adres eindigt op "<postcode> <stad>"; staat daar iets anders,
 * dan is dat laatste deel het land (de site schrijft die voluit, bijv.
 * "Londenstraat 48, 2000 Antwerpen, België").
 */
export function splitsAdres(adres: string): { stad: string; land: string } {
  // Sommige adressen gebruiken "·" in plaats van komma's.
  const delen = adres
    .split(/[,·]/)
    .map(d => d.trim())
    .filter(Boolean);
  if (delen.length === 0) return { stad: '', land: '' };

  const laatste = delen[delen.length - 1];

  // "1021 JC Amsterdam" → Nederland.
  const nederlands = laatste.match(/^\d{4}\s*[A-Z]{2}\s+(.+)$/);
  if (nederlands) return { stad: nederlands[1].trim(), land: 'Nederland' };

  // Het laatste deel is alleen een land als het er ook echt een is. Staat er
  // een plaatsnaam of een postcode, dan is dit het einde van een Nederlands
  // adres zonder land erachter.
  if (delen.length === 1 || !isLand(laatste)) {
    return { stad: schoonStad(laatste), land: 'Nederland' };
  }

  // "800 W Randolph St, Chicago, IL 60607, Verenigde Staten": het deel voor het
  // land is daar de staat met de postcode, niet de plaats. Zonder deze stap
  // heet de stad "IL" — en dan staat er "NY" en "HI" in het stedenmenu.
  const voorLand = delen[delen.length - 2] || '';
  if (/^[A-Z]{2}\s+\d{5}(-\d{4})?$/.test(voorLand)) {
    return { stad: schoonStad(delen[delen.length - 3] || ''), land: laatste };
  }

  return { stad: schoonStad(voorLand), land: laatste };
}

/** Haal postcodes weg zodat alleen de plaatsnaam overblijft. */
/**
 * De landen die in de lijst voorkomen, plus een ruime greep uit wat erbij kan
 * komen.
 *
 * Nodig omdat de oude vuistregel — "een landnaam bevat geen cijfers" — ook
 * opgaat voor een stadsnaam. Bij "Elandsstraat 158 A, Amsterdam" las de
 * ontleder daardoor Amsterdam als land en de straat als stad, en die straat
 * belandde vervolgens in het locatiefilter.
 *
 * Staat een land hier niet in, dan wordt het als stad gelezen en blijft het
 * land op Nederland staan. Dat is de zachte landing: de stad klopt dan nog
 * steeds, alleen het land niet.
 */
const LANDEN = new Set([
  'nederland', 'belgië', 'belgie', 'duitsland', 'frankrijk', 'italië', 'italie',
  'spanje', 'portugal', 'oostenrijk', 'zwitserland', 'denemarken', 'zweden',
  'noorwegen', 'finland', 'ierland', 'verenigd koninkrijk', 'engeland',
  'schotland', 'luxemburg', 'tsjechië', 'tsjechie', 'polen', 'hongarije',
  'kroatië', 'kroatie', 'griekenland', 'turkije', 'malta', 'roemenië',
  'roemenie', 'bulgarije', 'slovenië', 'slovenie', 'slowakije', 'estland',
  'letland', 'litouwen', 'ijsland', 'servië', 'servie', 'albanië', 'albanie',
  'verenigde staten', 'canada', 'mexico', 'guatemala', 'belize', 'costa rica',
  'panama', 'colombia', 'brazilië', 'brazilie', 'argentinië', 'argentinie',
  'peru', 'chili', 'suriname', 'aruba', 'curaçao', 'curacao', 'bonaire',
  'japan', 'china', 'zuid-korea', 'thailand', 'vietnam', 'indonesië',
  'indonesie', 'maleisië', 'maleisie', 'singapore', 'india', 'filipijnen',
  'marokko', 'egypte', 'zuid-afrika', 'kaapverdië', 'kaapverdie', 'israël',
  'israel', 'australië', 'australie', 'nieuw-zeeland',
]);

/**
 * Stadsdelen die een eigen plaatsnaam in het adres krijgen maar bij één stad
 * horen. Zonder dit staan New York, Brooklyn en Manhattan los in het
 * stedenmenu en in het locatiefilter, terwijl het één stad is — en dan zijn
 * het drie magere lijstjes in plaats van één goede.
 */
const STADSDELEN = new Map([
  ['brooklyn', 'New York'],
  ['manhattan', 'New York'],
  ['queens', 'New York'],
  ['the bronx', 'New York'],
  ['bronx', 'New York'],
  ['staten island', 'New York'],
]);

/**
 * Steden met een gangbare Nederlandse naam.
 *
 * De adressen geven de plaatselijke schrijfwijze — Wien, Paris, København — en
 * dat leest raar in een Nederlandse app. Alleen namen die in het Nederlands
 * echt anders zijn staan hier; Barcelona en Sevilla blijven dus met rust.
 * Twijfelgevallen zoals Mons/Bergen en Beijing/Peking laten we ook staan: een
 * verkeerde vertaling is erger dan een buitenlandse naam.
 */
const NEDERLANDSE_NAMEN = new Map([
  ['wien', 'Wenen'],
  ['paris', 'Parijs'],
  ['københavn', 'Kopenhagen'],
  ['kobenhavn', 'Kopenhagen'],
  ['copenhagen', 'Kopenhagen'],
  ['napoli', 'Napels'],
  ['milano', 'Milaan'],
  ['roma', 'Rome'],
  ['firenze', 'Florence'],
  ['venezia', 'Venetië'],
  ['torino', 'Turijn'],
  ['genova', 'Genua'],
  ['padova', 'Padua'],
  ['london', 'Londen'],
  ['lisboa', 'Lissabon'],
  ['praha', 'Praag'],
  ['prague', 'Praag'],
  ['warszawa', 'Warschau'],
  ['budapest', 'Boedapest'],
  ['beograd', 'Belgrado'],
  ['bucurești', 'Boekarest'],
  ['bucuresti', 'Boekarest'],
  ['athína', 'Athene'],
  ['athens', 'Athene'],
  ['köln', 'Keulen'],
  ['koln', 'Keulen'],
  ['berlin', 'Berlijn'],
  ['aachen', 'Aken'],
  ['bruxelles', 'Brussel'],
  ['liège', 'Luik'],
  ['liege', 'Luik'],
  ['namur', 'Namen'],
  ['strasbourg', 'Straatsburg'],
  ['tokyo', 'Tokio'],
  ['tōkyō', 'Tokio'],
  ['cairo', 'Caïro'],
  ['jerusalem', 'Jeruzalem'],
]);

function isLand(deel: string): boolean {
  return LANDEN.has(deel.trim().toLowerCase());
}

function schoonStad(deel: string): string {
  const uit = schoonStadRuw(deel);
  const sleutel = uit.toLowerCase();
  return STADSDELEN.get(sleutel) ?? NEDERLANDSE_NAMEN.get(sleutel) ?? uit;
}

function schoonStadRuw(deel: string): string {
  return deel
    // "19. 41004 Sevilla" — een huisnummer dat bij de stad terechtkwam
    .replace(/^\d+\.\s*/, '')
    // "1021 JC Amsterdam", "2000 Antwerpen"
    .replace(/^\d{4,6}\s*(?:[A-Z]{2}\s+)?/, '')
    // "Manchester M3 4EN"
    .replace(/\s+[A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]{2}$/i, '')
    // "Köln 50667"
    .replace(/\s+\d{4,6}$/, '')
    // "Napoli NA", "Milano MI" — de Italiaanse provincie achter de stad.
    // Ook "København K", de Deense wijkletter. Alleen als er een echte naam
    // voor staat, anders blijft er niets over.
    .replace(/^(.+?\S)\s+[A-Z]{1,2}$/, '$1')
    .trim();
}

/** Lees de restaurants uit een resultaatblok. */
export function parseItems(html: string): LijstItem[] {
  const blok = resultaatBlok(html);
  const items: LijstItem[] = [];
  const gezien = new Set<string>();

  const anker = /<a\s[^>]*href="(https?:\/\/snackspert\.nl\/restaurant\/([^/"]+)\/?)"([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;

  while ((m = anker.exec(blok)) !== null) {
    const [, url, slug, attributen, binnen] = m;
    if (gezien.has(slug)) continue;
    gezien.add(slug);

    const titel = attributen.match(/title="([^"]*)"/)?.[1] ?? '';
    const adresRuw = binnen.match(/class="address"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '';
    const adres = he.decode(adresRuw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
    const naamRuw = binnen.match(/class="smallTitle"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? titel;

    const { stad, land } = splitsAdres(adres);

    items.push({
      slug,
      naam: he.decode(naamRuw.replace(/<[^>]*>/g, '').trim()),
      adres,
      stad,
      land,
      afbeeldingUrl: binnen.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/i)?.[1] ?? '',
      paginaUrl: url.endsWith('/') ? url : `${url}/`,
    });
  }

  return items;
}

/** Alleen de slugs — voor de gefilterde pagina's, waar we de rest al kennen. */
export function parseSlugs(html: string): string[] {
  const blok = resultaatBlok(html);
  const uit = new Set<string>();
  for (const m of blok.matchAll(/href="https?:\/\/snackspert\.nl\/restaurant\/([^/"]+)\//gi)) {
    uit.add(m[1]);
  }
  return Array.from(uit);
}

/** De coördinaten uit de kaartdata op dezelfde pagina. */
export function parseCoords(html: string): Map<string, { lat: number; lng: number }> {
  const uit = new Map<string, { lat: number; lng: number }>();
  const match = html.match(/restaurantLocations\s*=\s*(\[[\s\S]*?\])\s*;/);
  if (!match) return uit;

  let ruw: Array<{ lat?: number; lng?: number; permalink?: string }>;
  try {
    ruw = JSON.parse(match[1]);
  } catch {
    return uit;
  }

  for (const m of ruw) {
    if (typeof m.lat !== 'number' || typeof m.lng !== 'number' || !m.permalink) continue;
    const slug = m.permalink.match(/\/restaurant\/([^/]+)\/?/)?.[1];
    if (slug) uit.set(slug, { lat: m.lat, lng: m.lng });
  }
  return uit;
}

/**
 * De filteropties, zoals FacetWP ze in de pagina zet.
 *
 * Ze staan in FWP_JSON.preload_data.facets als stukjes HTML. Dat hele object
 * parsen zou de volledige resultaatlijst meenemen, dus we pakken alleen de twee
 * velden die we nodig hebben en laten JSON.parse de escapes eruit halen.
 */
export function parseFacetOpties(html: string, naam: string): TermOptie[] {
  const vanaf = html.indexOf('FWP_JSON');
  if (vanaf < 0) return [];

  const re = new RegExp(`"${naam}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
  const treffer = html.slice(vanaf).match(re);
  if (!treffer) return [];

  let facetHtml: string;
  try {
    facetHtml = JSON.parse(`"${treffer[1]}"`);
  } catch {
    return [];
  }

  const opties: TermOptie[] = [];
  const gezien = new Set<string>();
  const voegToe = (slug: string, ruwLabel: string) => {
    const schoon = he.decode(ruwLabel.replace(/<[^>]*>/g, ' '))
      .replace(/\s*\(\d+\)\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!slug || gezien.has(slug)) return;
    gezien.add(slug);
    opties.push({ slug, label: schoon || slug });
  };

  for (const m of facetHtml.matchAll(/data-value="([^"]*)"[^>]*>([\s\S]*?)</g)) voegToe(m[1], m[2]);
  for (const m of facetHtml.matchAll(/<option[^>]*value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/g)) voegToe(m[1], m[2]);

  return opties;
}

/**
 * Het aantal resultaten dat de site zelf meldt, uit de pager in FWP_JSON.
 * Hiermee kunnen we controleren of we echt alles binnen hebben.
 */
export function parseTotaalAantal(html: string): number | null {
  const vanaf = html.indexOf('FWP_JSON');
  const bron = vanaf < 0 ? html : html.slice(vanaf);
  const m = bron.match(/"total_rows"\s*:\s*(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

/* ───────────────────────── Verzoeken ───────────────────────── */

/** Voer taken uit met maximaal `max` tegelijk. */
async function metPool<T>(taken: Array<() => Promise<T>>, max: number): Promise<T[]> {
  const uit: T[] = new Array(taken.length);
  let volgende = 0;
  const worker = async () => {
    while (true) {
      const i = volgende++;
      if (i >= taken.length) return;
      uit[i] = await taken[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(max, taken.length) }, worker));
  return uit;
}


/**
 * Eén pagina ophalen, met een paar nieuwe pogingen.
 *
 * Een 5xx of een afgebroken verbinding is bij een drukke WordPress-site vaak
 * tijdelijk. Meteen opgeven zou betekenen dat de hele app niets laat zien,
 * terwijl een seconde later wachten het wel had opgelost. Bij een 404 of een
 * andere 4xx heeft opnieuw proberen geen zin, dus daar stoppen we direct.
 */
async function haalPagina(zoekArgumenten: string, pogingen = 3): Promise<string> {
  const url = zoekArgumenten ? `${LIJST_URL}?${zoekArgumenten}` : LIJST_URL;

  let laatsteFout: Error | null = null;
  for (let poging = 1; poging <= pogingen; poging++) {
    try {
      const resp = await fetchMetTimeout(url, LIJST_TIMEOUT);
      if (resp.ok) return await resp.text();

      laatsteFout = new Error(`Overzichtspagina gaf ${resp.status}`);
      if (resp.status < 500) throw laatsteFout;
    } catch (e) {
      laatsteFout = e instanceof Error ? e : new Error(String(e));
      // Een 4xx hoeft niet opnieuw.
      if (/gaf 4\d\d/.test(laatsteFout.message)) throw laatsteFout;
    }

    if (poging < pogingen) {
      await new Promise((res) => setTimeout(res, 800 * poging));
    }
  }

  throw laatsteFout ?? new Error('Overzichtspagina niet bereikbaar');
}

/**
 * Haal een (eventueel gefilterde) lijst volledig op.
 *
 * `_per_page` laat de site alles in één antwoord geven, maar dat is niet iets
 * waar we blind op mogen vertrouwen: wordt die parameter ooit begrensd of
 * genegeerd, dan zouden we stilletjes maar 24 restaurants overhouden. Daarom
 * vergelijken we met het aantal dat de site zelf meldt en halen we de rest
 * desnoods per pagina op.
 *
 * @returns De HTML van elke pagina, samen compleet.
 */
async function haalVolledigeLijst(filter: string): Promise<string[]> {
  const argumenten = (extra: string) =>
    [filter, `_per_page=${ALLES_PER_PAGINA}`, extra].filter(Boolean).join('&');

  const eerste = await haalPagina(argumenten(''));
  const paginas = [eerste];

  const totaal = parseTotaalAantal(eerste);
  const perPagina = parseSlugs(eerste).length;

  // Niets te vergelijken, of alles zit er al in: klaar.
  if (!totaal || perPagina === 0 || perPagina >= totaal) return paginas;

  const aantalPaginas = Math.ceil(totaal / perPagina);
  const rest = await metPool(
    Array.from({ length: aantalPaginas - 1 }, (_, i) => async () => {
      try {
        return await haalPagina(argumenten(`_paged=${i + 2}`));
      } catch {
        return '';
      }
    }),
    // Twee tegelijk. Meer ziet er voor een firewall uit als scrapen, en dat is
    // precies waar de 403's vandaan kwamen.
    2
  );

  return paginas.concat(rest.filter(Boolean));
}

/**
 * Alles waarmee de app kan starten: de restaurants met adres en foto, hun
 * coördinaten, en welke filters er bestaan.
 *
 * Welke restaurants in welke categorie zitten hoort hier NIET bij. Dat zijn
 * ruim twintig extra aanvragen waar de meeste gebruikers er nul van nodig
 * hebben; die worden apart opgehaald met fetchTermLeden().
 */
export async function fetchSiteIndex(): Promise<SiteIndex> {
  // Stap 1: de ongefilterde pagina. Hier staan de filteropties in; die hebben we
  // nodig om te weten welke categorieën er zijn. We vragen meteen alles op, dan
  // komen de restaurants, hun adressen en de kaartdata in hetzelfde antwoord.
  const basisPaginas = await haalVolledigeLijst('');
  const basisHtml = basisPaginas[0];

  // De kaartdata staat op elke pagina en gaat over de hele collectie, dus die
  // hoeft maar één keer gelezen te worden; de items juist van alle pagina's.
  // Ontdubbelen: als er toch per pagina geladen is, kan een restaurant op de
  // rand van twee pagina's tweemaal voorbijkomen.
  const perSlug = new Map<string, LijstItem>();
  for (const item of basisPaginas.flatMap(parseItems)) {
    if (!perSlug.has(item.slug)) perSlug.set(item.slug, item);
  }
  const items = Array.from(perSlug.values());
  const coords = parseCoords(basisHtml);

  const alleCategorieen = parseFacetOpties(basisHtml, 'category');
  const dieten = parseFacetOpties(basisHtml, 'diet').map(o => ({
    slug: o.slug,
    // De facet schrijft "vega" met kleine letter; op de kaart en in het menu
    // staat het als eigennaam.
    label: o.label.charAt(0).toUpperCase() + o.label.slice(1),
  }));

  // "5 sterren" is geen keuken maar een beoordeling: die hoort bij het
  // sterrenfilter, niet bij de categorieën.
  const categorieen = alleCategorieen.filter(o => o.slug !== VIJF_STERREN_SLUG);

  return { items, coords, categorieen, dieten };
}

/**
 * Welke restaurants zitten in één categorie of dieet?
 *
 * Bewust per term, en bewust niet allemaal bij het opstarten. Dat deed de app
 * eerst wel: ruim twintig zware aanvragen tegelijk, goed voor zo'n 6 MB HTML
 * die vervolgens in één keer ontleed werd. Dat leverde twee problemen op die
 * beide in Sentry terechtkwamen — de beveiliging van de site herkende het
 * patroon als scrapen en gaf 403, en het ontleden blokkeerde het scherm tot
 * een halve minuut.
 *
 * Nu wordt een term pas opgehaald als hij nodig is, en verder rustig op de
 * achtergrond.
 */
export async function fetchTermLeden(param: TermParam, slug: string): Promise<string[]> {
  const paginas = await haalVolledigeLijst(`${param}=${encodeURIComponent(slug)}`);
  const uit = new Set<string>();
  for (const html of paginas) for (const s of parseSlugs(html)) uit.add(s);
  return Array.from(uit);
}
