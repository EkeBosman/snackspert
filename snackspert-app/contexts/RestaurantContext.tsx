import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { Restaurant, FilterState } from '../types';
// De app praat nog maar met één adres. De oude route — de overzichtspagina
// pagina voor pagina uitlezen, plus een recensiepagina per zaak — is eruit:
// dat waren zo'n tien aanvragen per start, en juist dat patroon liet de
// beveiliging van de site aanslaan bij meerdere gebruikers achter hetzelfde
// IP-adres. De parsers in services/lijst.ts blijven bestaan voor het
// detailscherm en voor splitsAdres.
import { TermOptie } from '../services/lijst';
import { fetchAppData, fetchDatums, datumPaginas } from '../services/snackspert';
import { meegeleverdeLijst } from '../services/meegeleverd';
import { loadCache, saveCache, leesDatumPeiling, schrijfDatumPeiling } from '../services/cache';
import { slugId } from '../utils/id';
import { meldFout } from '../services/foutmelding';

interface RestaurantContextValue {
  restaurants: Restaurant[];
  filteredRestaurants: Restaurant[];
  isLoading: boolean;
  isLoadingDetails: boolean;
  /** De categorieën/diëten worden nog opgehaald; filters zijn nog onvolledig. */
  termenLaden: boolean;
  loadingProgress: { loaded: number; total: number };
  error: string | null;
  filters: FilterState;
  setFilters: (filters: FilterState) => void;
  toggleCategory: (category: string) => void;
  toggleDieet: (dieet: string) => void;
  setZoekterm: (term: string) => void;
  setLocatie: (locatie: string) => void;
  setMinimumSterren: (sterren: number) => void;
  beschikbareCategorieen: string[];
  beschikbareDieten: string[];
  beschikbareSteden: string[];
  refresh: () => void;
}

const RestaurantContext = createContext<RestaurantContextValue | null>(null);

const LEGE_FILTERS: FilterState = {
  categorieen: [],
  dieten: [],
  zoekterm: '',
  locatie: '',
  minimumSterren: 0,
};

export function RestaurantProvider({ children }: { children: ReactNode }) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  // De filteropties zoals de site ze zelf aanbiedt, in de volgorde van de site.
  const [termen, setTermen] = useState<{ categorieen: TermOptie[]; dieten: TermOptie[] }>({
    categorieen: [],
    dieten: [],
  });
  const stopBackgroundRef = useRef(false);
  const [filters, setFilters] = useState<FilterState>(LEGE_FILTERS);

  // Wachtrij voor het ophalen van categorieën en diëten, één voor één.
  const [termenLaden, setTermenLaden] = useState(false);
  // De laatst bekende lijst, zodat de achtergrondlader hem kan opslaan zonder
  // zichzelf opnieuw te laten opbouwen.
  const allRef = useRef<Restaurant[]>([]);
  /** De Last-Modified van het laatste volledige antwoord, voor de 304-vraag. */
  const sindsRef = useRef<string | null>(null);

  /**
   * Haalt de toevoegdatums erbij, nadat de lijst al in beeld staat.
   *
   * Kennen we er nog geen, dan halen we alles op; weten we het grootste deel
   * al uit de cache, dan is alleen de nieuwste pagina nog interessant, want
   * alleen daar kan iets bij gekomen zijn. Dat scheelt zeven aanvragen per
   * start.
   */
  const vulDatumsAan = useCallback(async (huidig: Restaurant[]) => {
    const paginas = datumPaginas({
      totaal: huidig.length,
      bekend: huidig.filter(r => r.datum).length,
      gepeildOp: await leesDatumPeiling(),
      nu: Date.now(),
    });
    if (paginas === 0) return;

    const datums = await fetchDatums(paginas);
    if (stopBackgroundRef.current) return;
    if (datums.size > 0) await schrijfDatumPeiling(Date.now());
    if (datums.size === 0) return;

    let veranderd = 0;
    const bijgewerkt = huidig.map(r => {
      const datum = datums.get(r.slug);
      if (!datum || datum === r.datum) return r;
      veranderd++;
      return { ...r, datum };
    });
    if (veranderd === 0) return;

    allRef.current = bijgewerkt;
    setRestaurants(bijgewerkt);
    await saveCache(bijgewerkt);
  }, []);

  /**
   * Haalt de lijst op waar de kaart, de lijst en de filters op draaien.
   *
   * Eén adres, één aanvraag. Hiervoor waren dit bijna achthonderd aanvragen en
   * 35 MB per nieuwe gebruiker, en dat patroon liet de beveiliging van de site
   * aanslaan zodra meerdere mensen achter hetzelfde IP-adres zaten.
   *
   * Meestal kost het zelfs helemaal niets: we sturen het moment mee van wat we
   * al hebben, en is er niets veranderd, dan antwoordt de site met 304 en nul
   * bytes.
   *
   * @param cachedBySlug    Wat we al weten, op slug. De recensieteksten en de
   *   toevoegdatums komen niet uit het endpoint, dus die halen we hieruit.
   * @param altijdVolledig  Het moment niet meesturen, dus altijd de hele lijst.
   */
  const loadRestaurants = useCallback(async (
    cachedBySlug: Map<string, Restaurant>,
    /**
     * Haalt de volledige lijst op, ook als de site zegt dat er niets is
     * veranderd. Voor het omlaagtrekken: wie daar zelf om vraagt hoort niet
     * met een 304 te worden afgescheept. En mocht de site ooit vergeten zijn
     * moment bij te werken, dan is dit de uitweg.
     */
    altijdVolledig = false,
    cacheOuderdomMs: number | null = null
  ) => {
    setError(null);
    stopBackgroundRef.current = false;

    const begonnenOp = Date.now();
    const heeftCache = cachedBySlug.size > 0;
    if (!heeftCache) {
      setIsLoading(true);
      setLoadingProgress({ loaded: 0, total: 0 });
    }

    try {
      // Stap 1: het endpoint op de site, dat alles in één aanvraag geeft —
      // restaurants, adressen, foto's, coördinaten, sterren, categorieën en
      // diëten. Lukt dat, dan zijn we hier klaar.
      //
      // Hiervoor waren dit bijna 800 aanvragen en 35 MB per nieuwe gebruiker,
      // waarvan het grootste deel één recensiepagina per restaurant om er de
      // sterren uit te tellen.
      const antwoord = await fetchAppData(altijdVolledig ? null : sindsRef.current);
      if (stopBackgroundRef.current) return;

      // 304: de site zegt dat er sinds ons vorige bezoek niets is veranderd.
      // Geen body, niets om te verwerken — wat we tonen klopt nog. Dit scheelt
      // bijna 300 kB bij vrijwel elke start, en de site evenveel.
      if (antwoord.ongewijzigd) {
        setIsLoading(false);
        setError(null);
        void vulDatumsAan(allRef.current);
        return;
      }

      const via = antwoord.data;

      // De recensieteksten en de toevoegdatums komen niet uit het endpoint,
      // maar staan wel in de cache van een eerdere sessie. Die houden we vast,
      // zodat de datums niet elke start opnieuw opgehaald hoeven.
      const metTekst = via.restaurants.map(r => {
        const cached = cachedBySlug.get(r.slug);
        if (!cached) return r;
        const tekst = cached.tekst || r.tekst;
        const datum = r.datum ?? cached.datum ?? null;
        return tekst === r.tekst && datum === r.datum ? r : { ...r, tekst, datum };
      });

      setTermen({
        categorieen: via.categorieen.map(label => ({ slug: label, label })),
        dieten: via.dieten.map(label => ({ slug: label, label })),
      });

      allRef.current = metTekst;
      setRestaurants(metTekst);
      setIsLoading(false);
      setError(null);
      sindsRef.current = antwoord.gewijzigdOp;
      await saveCache(metTekst, antwoord.gewijzigdOp);

      // De lijst staat er al; de datums komen er daarna bij voor de
      // "Nieuwste"-sortering. Lukt dat niet, dan merkt niemand er iets van.
      void vulDatumsAan(metTekst);
    } catch (e) {
      // Er is geen terugval meer, en dat is met opzet.
      //
      // De oude route las de site pagina voor pagina uit: zo'n tien aanvragen
      // per start. Juist dat patroon liet de beveiliging van de site
      // aanslaan — bij meerdere gebruikers achter hetzelfde IP-adres werd
      // alles geweigerd. Eén mislukte aanvraag mag niet uitmonden in een
      // stortvloed.
      //
      // Wat er wél gebeurt: we laten staan wat er al is. Dat is de cache van
      // een vorige sessie, of anders de lijst die in de app zelf is
      // meegeleverd. Een leeg scherm komt er dus niet meer van.
      // Een afgebroken aanvraag is bijna altijd gewoon iemand die de app
      // wegklikt terwijl hij nog laadt; in de meldingen stond dan ook
      // "In Foreground: false". Dat is geen fout in de app, en het verdringt
      // de meldingen waar je wél iets aan hebt.
      const afgebroken = e instanceof Error && /abort/i.test(`${e.name} ${e.message}`);
      if (!afgebroken) {
        meldFout(e, 'restaurants-laden', { heeftCache, duurMs: Date.now() - begonnenOp });
      }
      if (allRef.current.length === 0) {
        setError('De restaurants zijn even niet op te halen. Controleer je internetverbinding en probeer het zo nog eens.');
      }
      setIsLoading(false);
    }
  }, [vulDatumsAan]);

  // Bij opstarten: eerst cache tonen (direct), daarna verversen.
  useEffect(() => {
    let geannuleerd = false;

    (async () => {
      const cache = await loadCache();
      if (geannuleerd) return;

      let cachedBySlug = new Map<string, Restaurant>();
      let ouderdom: number | null = null;
      if (cache) {
        // Het moment uit de vorige sessie terug in de hand, anders vragen we
        // bij elke start weer de volledige lijst op en heeft de 304 geen zin.
        sindsRef.current = cache.gewijzigdOp ?? null;
        allRef.current = cache.restaurants;
        setRestaurants(cache.restaurants);
        setIsLoading(false);
        cachedBySlug = new Map(cache.restaurants.map(r => [r.slug, r]));
        ouderdom = Date.now() - cache.timestamp;
      } else {
        // Allereerste start: nog geen cache. Toon vast de lijst die in de app
        // is meegeleverd, zodat er restaurants staan ook als het ophalen
        // hierna mislukt. Hij wordt een paar tellen later vervangen door de
        // verse lijst.
        const vast = meegeleverdeLijst();
        if (vast && !geannuleerd) {
          allRef.current = vast.restaurants;
          setRestaurants(vast.restaurants);
          // Ook als basis voor het samenvoegen straks. Het endpoint stuurt geen
          // toevoegdatum mee, dus zonder dit zou de verse lijst de datums uit
          // de meegeleverde kopie overschrijven met niets — en dan haalt de app
          // ze alsnog zelf op, in acht aanvragen.
          cachedBySlug = new Map(vast.restaurants.map(r => [r.slug, r]));
          setTermen({
            categorieen: vast.categorieen.map(label => ({ slug: label, label })),
            dieten: vast.dieten.map(label => ({ slug: label, label })),
          });
          setIsLoading(false);
        }
      }

      loadRestaurants(cachedBySlug, false, ouderdom);
    })();

    return () => {
      geannuleerd = true;
      stopBackgroundRef.current = true;
    };
  }, [loadRestaurants]);

  // Pull-to-refresh: alle recensies opnieuw lezen, met hergebruik van bekende
  // coördinaten zodat er niet opnieuw gegeocodeerd wordt.
  const refresh = useCallback(() => {
    const huidigBySlug = new Map(restaurants.map(r => [r.slug, r]));
    loadRestaurants(huidigBySlug, true);
  }, [restaurants, loadRestaurants]);

  const toggleCategory = useCallback((category: string) => {
    setFilters(prev => ({
      ...prev,
      categorieen: prev.categorieen.includes(category)
        ? prev.categorieen.filter(c => c !== category)
        : [...prev.categorieen, category],
    }));
  }, []);

  const toggleDieet = useCallback((dieet: string) => {
    setFilters(prev => ({
      ...prev,
      dieten: prev.dieten.includes(dieet)
        ? prev.dieten.filter(d => d !== dieet)
        : [...prev.dieten, dieet],
    }));
  }, []);

  const setZoekterm = useCallback((term: string) => {
    setFilters(prev => ({ ...prev, zoekterm: term }));
  }, []);

  const setLocatie = useCallback((locatie: string) => {
    setFilters(prev => ({ ...prev, locatie }));
  }, []);

  const setMinimumSterren = useCallback((sterren: number) => {
    setFilters(prev => ({
      ...prev,
      minimumSterren: prev.minimumSterren === sterren ? 0 : sterren,
    }));
  }, []);

  /**
   * De categorieën zoals de site ze aanbiedt. Lukt dat niet (geen verbinding
   * bij een koude start), dan vallen we terug op wat er in de geladen
   * restaurants zit, zodat het menu nooit leeg is.
   */
  const beschikbareCategorieen = useMemo(() => {
    if (termen.categorieen.length > 0) return termen.categorieen.map(t => t.label);
    const uit = new Set<string>();
    for (const r of restaurants) for (const c of r.categorieen) uit.add(c);
    return Array.from(uit).sort();
  }, [termen.categorieen, restaurants]);

  const beschikbareDieten = useMemo(() => {
    if (termen.dieten.length > 0) return termen.dieten.map(t => t.label);
    const uit = new Set<string>();
    for (const r of restaurants) for (const d of r.dieten ?? []) uit.add(d);
    return Array.from(uit).sort();
  }, [termen.dieten, restaurants]);

  const beschikbareSteden = useMemo(() => {
    const stadCount = new Map<string, number>();
    for (const r of restaurants) {
      if (r.stad) {
        stadCount.set(r.stad, (stadCount.get(r.stad) || 0) + 1);
      }
    }
    return Array.from(stadCount.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([stad]) => stad);
  }, [restaurants]);

  const filteredRestaurants = useMemo(() => {
    return restaurants.filter(r => {
      if (filters.zoekterm) {
        const term = filters.zoekterm.toLowerCase();
        if (!r.naam.toLowerCase().includes(term) && !r.adres.toLowerCase().includes(term)) {
          return false;
        }
      }
      if (filters.locatie) {
        const loc = filters.locatie.trim().toLowerCase();
        const stad = r.stad.trim().toLowerCase();
        // Op de stad vergelijken, niet "komt ergens in het adres voor". Dat
        // laatste gaf bij Utrecht ook de zaken aan de Utrechtsestraat in
        // Amsterdam. Alleen als de stad onbekend is valt het terug op het
        // adres, want dan is er niets beters.
        const past = stad ? stad === loc : r.adres.toLowerCase().includes(loc);
        if (!past) return false;
      }
      if (filters.categorieen.length > 0) {
        if (!filters.categorieen.some(c => r.categorieen.includes(c))) {
          return false;
        }
      }
      // Dieet is een eis, niet een keuze uit meer: kies je Vega én Vegan, dan
      // wil je zaken die beide bieden.
      if (filters.dieten.length > 0) {
        const eigen = r.dieten ?? [];
        if (!filters.dieten.every(d => eigen.includes(d))) {
          return false;
        }
      }
      if (filters.minimumSterren > 0 && r.sterren < filters.minimumSterren) {
        return false;
      }
      return true;
    });
  }, [restaurants, filters]);

  // In een useMemo: zonder dit krijgt elke consument een nieuw object bij
  // elke render van deze provider, en die rendert tijdens het laden van de
  // categorieën elke anderhalve seconde. Dan hertekent ook het detailscherm
  // steeds opnieuw, en zet het telkens opnieuw zijn titel en terugknop.
  const value: RestaurantContextValue = useMemo(
    () => ({
      restaurants,
      filteredRestaurants,
      isLoading,
      isLoadingDetails,
      termenLaden,
      loadingProgress,
      error,
      filters,
      setFilters,
      toggleCategory,
      toggleDieet,
      setZoekterm,
      setLocatie,
      setMinimumSterren,
      beschikbareCategorieen,
      beschikbareDieten,
      beschikbareSteden,
      refresh,
    }),
    [
      restaurants,
      filteredRestaurants,
      isLoading,
      isLoadingDetails,
      termenLaden,
      loadingProgress,
      error,
      filters,
      setFilters,
      toggleCategory,
      toggleDieet,
      setZoekterm,
      setLocatie,
      setMinimumSterren,
      beschikbareCategorieen,
      beschikbareDieten,
      beschikbareSteden,
      refresh,
    ]
  );

  return (
    <RestaurantContext.Provider value={value}>
      {children}
    </RestaurantContext.Provider>
  );
}

export function useRestaurants() {
  const ctx = useContext(RestaurantContext);
  if (!ctx) throw new Error('useRestaurants must be used within RestaurantProvider');
  return ctx;
}
