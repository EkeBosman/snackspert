import { File, Paths } from 'expo-file-system';
import { Restaurant } from '../types';

/**
 * Persistente cache voor de volledig geladen restaurantlijst.
 *
 * Doel: de kaart hoeft na de allereerste keer niet opnieuw ~700 pagina's te
 * scrapen en te geocoden. Bij een herstart tonen we direct de cache en
 * verversen we alleen de goedkope summary-lijst om nieuwe/verwijderde
 * restaurants te detecteren.
 */

// Versienummer in de bestandsnaam: bump dit als het Restaurant-formaat wijzigt,
// zodat oude caches automatisch genegeerd worden.
const CACHE_FILE_NAME = 'restaurants-cache.v1.json';

interface CachePayload {
  timestamp: number;
  restaurants: Restaurant[];
  /**
   * De Last-Modified die de site meestuurde. Bij de volgende start vragen we
   * daarmee "alleen iets sturen als er daarna wat veranderd is", en dan komt er
   * meestal 304 terug: nul bytes in plaats van bijna 300 kB.
   */
  gewijzigdOp?: string | null;
}

function getCacheFile(): File {
  return new File(Paths.document, CACHE_FILE_NAME);
}

/**
 * Lees de gecachte restaurants. Geeft null terug als er geen (geldige) cache is.
 */
export async function loadCache(): Promise<CachePayload | null> {
  try {
    const file = getCacheFile();
    if (!file.exists) return null;

    const raw = await file.text();
    const parsed = JSON.parse(raw) as CachePayload;

    if (!parsed || !Array.isArray(parsed.restaurants) || parsed.restaurants.length === 0) {
      return null;
    }

    // Een cache van een oudere versie mist `land` en `dieten`. Die vullen we
    // hier aan in plaats van de cache weg te gooien: dan houden bestaande
    // gebruikers hun sterren, en de verse gegevens overschrijven dit zo toch.
    return {
      ...parsed,
      restaurants: parsed.restaurants.map(r => ({
        ...r,
        land: r.land ?? '',
        dieten: Array.isArray(r.dieten) ? r.dieten : [],
        categorieen: Array.isArray(r.categorieen) ? r.categorieen : [],
      })),
    };
  } catch {
    // Corrupte of onleesbare cache: negeren alsof er geen cache is.
    return null;
  }
}

/**
 * Sla de volledige restaurantlijst op naar schijf.
 * Een lege lijst wordt bewust NIET opgeslagen: die duidt vrijwel altijd op
 * een storing, en zou een goede bestaande cache overschrijven.
 */
export async function saveCache(
  restaurants: Restaurant[],
  gewijzigdOp?: string | null
): Promise<void> {
  if (!restaurants || restaurants.length === 0) return;
  try {
    const file = getCacheFile();
    const payload: CachePayload = {
      timestamp: Date.now(),
      restaurants,
      gewijzigdOp: gewijzigdOp ?? null,
    };
    // Maak het bestand expliciet aan als het nog niet bestaat, zodat we niet
    // afhankelijk zijn van impliciet aanmaak-gedrag van write().
    if (!file.exists) {
      file.create();
    }
    file.write(JSON.stringify(payload));
  } catch {
    // Schrijffouten mogen de app nooit laten crashen; cache is best-effort.
  }
}

/**
 * Wanneer er voor het laatst bij WordPress naar nieuwe toevoegdatums is
 * gevraagd.
 *
 * Een handvol restaurants staat niet in die lijst en krijgt dus nooit een
 * datum. Zonder dit geheugensteuntje zou de app daaruit elke start opnieuw
 * concluderen dat er nog datums te halen zijn, en dus elke start opnieuw
 * aankloppen bij de site. Nu hooguit één keer per dag.
 *
 * Apart van de restaurantcache, zodat een bestaande cache hier niet door
 * ongeldig wordt.
 */
const DATUM_PEILING_FILE = 'datums-gepeild.v1.json';

export async function leesDatumPeiling(): Promise<number> {
  try {
    const file = new File(Paths.document, DATUM_PEILING_FILE);
    if (!file.exists) return 0;
    const tijd = JSON.parse(await file.text())?.tijd;
    return typeof tijd === 'number' ? tijd : 0;
  } catch {
    return 0;
  }
}

export async function schrijfDatumPeiling(tijd: number): Promise<void> {
  try {
    const file = new File(Paths.document, DATUM_PEILING_FILE);
    if (!file.exists) file.create();
    file.write(JSON.stringify({ tijd }));
  } catch {
    // Lukt dit niet, dan wordt er volgende start opnieuw gekeken. Geen ramp.
  }
}

/**
 * Verwijder de cache (handig voor debuggen of een "harde ververs").
 */
export async function clearCache(): Promise<void> {
  try {
    const file = getCacheFile();
    if (file.exists) file.delete();
  } catch {
    // Negeren.
  }
}
