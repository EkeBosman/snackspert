import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { Restaurant, FilterState } from '../types';
import {
  fetchAlleRestaurants,
  fetchRestaurantDetail,
} from '../services/api';
import {
  fetchSiteIndex,
  fetchTermLeden,
  SiteIndex,
  TermOptie,
  TermParam,
  VIJF_STERREN,
} from '../services/lijst';
import { fetchAppData, fetchDatums, datumPaginas } from '../services/snackspert';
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

// Pauze tussen twee term-aanvragen. Twintig termen achter elkaar zonder pauze
// is precies het patroon dat de beveiliging van de site als scrapen zag.
const TERM_PAUZE_MS = 1500;

// Zijn de categorieën recenter dan dit, dan hoeven ze niet opnieuw. Ze
// veranderen zelden, en elke ververs is twintig aanvragen.
const TERMEN_VERS_MS = 24 * 60 * 60 * 1000;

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
  const termWachtrij = useRef<Array<{ param: TermParam; optie: TermOptie }>>([]);
  const termGeladen = useRef(new Set<string>());
  const termBezig = useRef(false);
  const [termenLaden, setTermenLaden] = useState(false);
  // De laatst bekende lijst, zodat de achtergrondlader hem kan opslaan zonder
  // zichzelf opnieuw te laten opbouwen.
  const allRef = useRef<Restaurant[]>([]);

  /**
   * Zet de overzichtsgegevens om in een volledige restaurantlijst, met
   * hergebruik van wat er al in de cache staat.
   *
   * Uit de index komen adres, stad, land, foto en coördinaten. Uit de cache
   * komen de sterren, de recensietekst en de categorieën: de eerste twee zijn
   * alleen uit de recensiepagina te halen, de laatste worden apart opgehaald
   * (zie vulTermenAan).
   */
  const bouwLijst = useCallback((
    index: SiteIndex,
    idsPerSlug: Map<string, { id: number; naam: string; paginaUrl: string; afbeeldingUrl: string }>,
    cachedBySlug: Map<string, Restaurant>
  ): Restaurant[] => {
    return index.items.map(item => {
      const cached = cachedBySlug.get(item.slug);
      const wp = idsPerSlug.get(item.slug);
      const coord = index.coords.get(item.slug);

      return {
        // Afgeleid van de slug, niet van WordPress: een mislukte aanvraag gaf
        // iedereen id 0, en dan opende elke zaak dezelfde pagina.
        id: slugId(item.slug),
        naam: item.naam || wp?.naam || cached?.naam || '',
        slug: item.slug,
        adres: item.adres,
        stad: item.stad,
        land: item.land,
        tekst: cached?.tekst ?? '',
        sterren: cached?.sterren ?? 0,
        sterrenTekst: cached?.sterrenTekst ?? '',
        afbeeldingUrl: item.afbeeldingUrl || wp?.afbeeldingUrl || cached?.afbeeldingUrl || '',
        paginaUrl: item.paginaUrl || wp?.paginaUrl || cached?.paginaUrl || '',
        // Wat de cache al wist blijft staan; nieuwe termen komen er op de
        // achtergrond bij.
        categorieen: cached?.categorieen ?? [],
        dieten: cached?.dieten ?? [],
        latitude: coord?.lat ?? cached?.latitude ?? null,
        longitude: coord?.lng ?? cached?.longitude ?? null,
        // Dit pad leest de site zelf uit; daar staat geen datum bij.
        datum: cached?.datum ?? null,
      };
    });
  }, []);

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

  /** Zet de leden van één term op de restaurants waar ze bij horen. */
  const pasTermToe = useCallback((param: TermParam, optie: TermOptie, slugs: string[]) => {
    const leden = new Set(slugs);
    setRestaurants(vorige => {
      const nieuw = vorige.map(r => {
        if (!leden.has(r.slug)) return r;

        // "5 sterren" is geen keuken maar een beoordeling. Zit een restaurant
        // erin, dan kennen we zijn score zonder de recensie te lezen.
        if (optie.slug === VIJF_STERREN) {
          return r.sterren === 0 ? { ...r, sterren: 5, sterrenTekst: '⭐⭐⭐⭐⭐' } : r;
        }

        const veld = param === '_diet' ? 'dieten' : 'categorieen';
        const huidig = r[veld] ?? [];
        return huidig.includes(optie.label) ? r : { ...r, [veld]: [...huidig, optie.label] };
      });
      allRef.current = nieuw;
      return nieuw;
    });
  }, []);

  /**
   * Werk de wachtrij af: één term tegelijk, met een pauze ertussen.
   *
   * Niet parallel en niet bij het opstarten. De app haalde eerst alle termen
   * tegelijk op — ruim twintig zware aanvragen, zo'n 6 MB HTML — en dat leverde
   * twee problemen op: de beveiliging van de site gaf 403 omdat het op scrapen
   * leek, en het ontleden blokkeerde het scherm tot een halve minuut.
   */
  const verwerkTermen = useCallback(async () => {
    if (termBezig.current) return;
    termBezig.current = true;
    setTermenLaden(true);

    try {
      while (termWachtrij.current.length > 0 && !stopBackgroundRef.current) {
        const volgende = termWachtrij.current.shift();
        if (!volgende) break;

        const sleutel = `${volgende.param}:${volgende.optie.slug}`;
        if (termGeladen.current.has(sleutel)) continue;

        try {
          const slugs = await fetchTermLeden(volgende.param, volgende.optie.slug);
          termGeladen.current.add(sleutel);
          pasTermToe(volgende.param, volgende.optie, slugs);
        } catch {
          // Eén mislukte term mag de rest niet ophouden; bij de volgende
          // ververs komt hij opnieuw langs.
        }

        if (termWachtrij.current.length > 0) {
          await new Promise(res => setTimeout(res, TERM_PAUZE_MS));
        }
      }
    } finally {
      termBezig.current = false;
      setTermenLaden(false);
    }
  }, [pasTermToe]);

  /**
   * Kernlogica.
   *
   * Stap 1 levert in een kleine twintig verzoeken alles waar de kaart, de lijst
   * en de filters op draaien. Stap 2 vult op de achtergrond de sterren bij van
   * de restaurants waarvan we die nog niet kennen — doorgaans alleen nieuwe
   * recensies, want de cache houdt ze vast.
   *
   * @param cachedBySlug   Wat we al weten, op slug.
   * @param forceRescrape  Alle recensiepagina's opnieuw lezen (pull-to-refresh),
   *   om gewijzigde beoordelingen op te pikken.
   */
  const loadRestaurants = useCallback(async (
    cachedBySlug: Map<string, Restaurant>,
    forceRescrape = false,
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
      try {
        const via = await fetchAppData();
        if (stopBackgroundRef.current) return;

        // De recensieteksten komen niet mee uit het endpoint; die staan wel in
        // de cache van een eerdere sessie, dus die houden we vast.
        // De recensieteksten en de toevoegdatums komen niet uit het endpoint,
        // maar staan wel in de cache van een eerdere sessie. Die houden we
        // vast, zodat de datums niet elke start opnieuw opgehaald hoeven.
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
        // Alles is binnen, dus er valt niets meer op de achtergrond te halen.
        termWachtrij.current = [];
        for (const label of [...via.categorieen, ...via.dieten]) {
          termGeladen.current.add(label);
        }

        allRef.current = metTekst;
        setRestaurants(metTekst);
        setIsLoading(false);
        await saveCache(metTekst);

        // De lijst staat er al; de datums komen er daarna bij voor de
        // "Nieuwste"-sortering. Lukt dat niet, dan merkt niemand er iets van.
        void vulDatumsAan(metTekst);
        return;
      } catch (e) {
        // Geen endpoint (of iets onverwachts): terugvallen op de oude route,
        // die de site pagina voor pagina uitleest. Trager en zwaarder, maar de
        // app blijft werken.
        meldFout(e, 'endpoint-overslaan', { duurMs: Date.now() - begonnenOp });
      }

      // Stap 2: de oude route. De overzichtspagina plus de REST-lijst voor de
      // post-id's, allebei tegelijk.
      const [index, summaries] = await Promise.all([
        fetchSiteIndex(),
        // De id's zijn een nette-maar-niet-essentiële toevoeging; valt dit om,
        // dan werkt de app verder op de slug.
        fetchAlleRestaurants().catch(() => []),
      ]);

      if (stopBackgroundRef.current) return;

      // Een lege lijst betekent vrijwel zeker een storing. Dan laten we staan
      // wat er al is in plaats van een goede cache weg te gooien.
      if (index.items.length === 0) {
        if (!heeftCache) {
          setError('Kon geen restaurants ophalen. Controleer je internetverbinding en probeer opnieuw.');
        }
        setIsLoading(false);
        return;
      }

      if (index.categorieen.length > 0 || index.dieten.length > 0) {
        setTermen({ categorieen: index.categorieen, dieten: index.dieten });
      }

      // De categorie "5 sterren" zit niet in het filtermenu maar levert wel
      // meteen de beoordeling van ruim honderd zaken op, dus die voorop.
      const alleTermen: Array<{ param: TermParam; optie: TermOptie }> = [
        { param: '_category', optie: { slug: VIJF_STERREN, label: '5 sterren' } },
        ...index.dieten.map(optie => ({ param: '_diet' as TermParam, optie })),
        ...index.categorieen.map(optie => ({ param: '_category' as TermParam, optie })),
      ];

      const idsPerSlug = new Map(summaries.map(s => [s.slug, s]));
      const all = bouwLijst(index, idsPerSlug, cachedBySlug);

      allRef.current = all;
      setRestaurants(all);
      setIsLoading(false);

      // De app is nu bruikbaar: kaart, lijst, zoeken en locatie.
      await saveCache(all);

      // Categorieën en diëten op de achtergrond. Had de cache ze recent nog,
      // dan slaan we dat over — ze veranderen zelden, en elke ronde is twintig
      // aanvragen op de site.
      const termenVers =
        !forceRescrape &&
        cacheOuderdomMs !== null &&
        cacheOuderdomMs < TERMEN_VERS_MS &&
        all.some(r => r.categorieen.length > 0);

      if (termenVers) {
        for (const t of alleTermen) termGeladen.current.add(`${t.param}:${t.optie.slug}`);
      } else {
        termGeladen.current = new Set();
        termWachtrij.current = alleTermen;
        void verwerkTermen().then(() => saveCache(allRef.current));
      }

      const indexBySlug = new Map(all.map((r, i) => [r.slug, i]));

      // Stap 2: sterren. Alleen waar we ze nog niet hebben — een restaurant met
      // tekst maar zonder sterren is al eens gelezen en heeft er simpelweg geen.
      const teLaden = forceRescrape
        ? all
        : all.filter(r => r.sterren === 0 && !r.tekst);

      if (teLaden.length === 0) return;

      setIsLoadingDetails(true);
      setLoadingProgress({ loaded: 0, total: teLaden.length });

      // Doorlopende werkploeg: CONCURRENCY pagina's tegelijk, zonder gaten
      // tussen batches (elke worker pakt meteen het volgende item op).
      const CONCURRENCY = 16;
      let errorCount = 0;
      let verwerkt = 0;
      let volgende = 0;

      const worker = async () => {
        while (!stopBackgroundRef.current) {
          const i = volgende++;
          if (i >= teLaden.length) return;
          const r = teLaden[i];

          try {
            // Coördinaten kennen we al; meegeven zodat de dure geocoding wordt
            // overgeslagen (alleen terugval als ze ontbreken).
            const bekend = r.latitude && r.longitude
              ? { lat: r.latitude, lng: r.longitude }
              : null;
            const detail = await fetchRestaurantDetail(r.paginaUrl, bekend);
            const idx = indexBySlug.get(r.slug);
            if (idx !== undefined) {
              const huidig = all[idx];
              all[idx] = {
                ...huidig,
                tekst: detail.tekst || huidig.tekst,
                // Een gelezen beoordeling gaat voor op de schatting uit de
                // categorie "5 sterren".
                sterren: detail.sterren ?? huidig.sterren,
                sterrenTekst: detail.sterrenTekst || huidig.sterrenTekst,
                latitude: huidig.latitude ?? detail.latitude ?? null,
                longitude: huidig.longitude ?? detail.longitude ?? null,
              };
            }
          } catch {
            errorCount++;
          }

          verwerkt++;
          if (verwerkt % 8 === 0 || verwerkt === teLaden.length) {
            setRestaurants([...all]);
            setLoadingProgress({ loaded: verwerkt, total: teLaden.length });
          }
          // Tussentijds opslaan zodat een afgesloten app de voortgang behoudt.
          if (verwerkt % 75 === 0) {
            await saveCache(all);
          }
          // Adaptieve rem als de server veel fouten geeft (bijv. Wordfence).
          if (errorCount > 15) {
            await new Promise(res => setTimeout(res, 400));
          }
        }
      };

      await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

      setRestaurants([...all]);
      setLoadingProgress({ loaded: teLaden.length, total: teLaden.length });
      await saveCache(all);
    } catch (e) {
      // Hier komt alleen een echte storing terecht: losse pagina's die mislukken
      // worden per stuk opgevangen. Dit wil je dus weten.
      // duurMs erbij: zo is in de melding te zien of het verzoek meteen
      // sneuvelde (geen bereik) of eerst lang bleef hangen (de server).
      meldFout(e, 'restaurants-laden', { heeftCache, duurMs: Date.now() - begonnenOp });
      // De technische reden gaat naar Sentry; de gebruiker heeft daar niets
      // aan. "Overzichtspagina gaf 504" zegt hem niets, en suggereert dat hij
      // iets fout deed.
      setError('De restaurants zijn even niet op te halen. Controleer je internetverbinding en probeer het zo nog eens.');
      setIsLoading(false);
    } finally {
      setIsLoadingDetails(false);
    }
  }, [bouwLijst, vulDatumsAan]);

  // Bij opstarten: eerst cache tonen (direct), daarna verversen.
  useEffect(() => {
    let geannuleerd = false;

    (async () => {
      const cache = await loadCache();
      if (geannuleerd) return;

      let cachedBySlug = new Map<string, Restaurant>();
      let ouderdom: number | null = null;
      if (cache) {
        allRef.current = cache.restaurants;
        setRestaurants(cache.restaurants);
        setIsLoading(false);
        cachedBySlug = new Map(cache.restaurants.map(r => [r.slug, r]));
        ouderdom = Date.now() - cache.timestamp;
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

  /**
   * Kiest iemand een filter waarvan de leden nog niet opgehaald zijn, dan gaat
   * die term voorop in de wachtrij. Anders zou je tot een minuut moeten wachten
   * tot hij vanzelf aan de beurt is.
   */
  const filterSleutel = `${filters.categorieen.join('|')}#${filters.dieten.join('|')}`;
  useEffect(() => {
    const gewenst: Array<{ param: TermParam; optie: TermOptie }> = [];

    const zoek = (label: string, lijst: TermOptie[], param: TermParam) => {
      const optie = lijst.find(t => t.label === label);
      if (optie && !termGeladen.current.has(`${param}:${optie.slug}`)) {
        gewenst.push({ param, optie });
      }
    };
    for (const label of filters.categorieen) zoek(label, termen.categorieen, '_category');
    for (const label of filters.dieten) zoek(label, termen.dieten, '_diet');

    if (gewenst.length === 0) return;

    const voorop = new Set(gewenst.map(t => `${t.param}:${t.optie.slug}`));
    termWachtrij.current = [
      ...gewenst,
      ...termWachtrij.current.filter(t => !voorop.has(`${t.param}:${t.optie.slug}`)),
    ];
    void verwerkTermen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterSleutel, termen]);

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
