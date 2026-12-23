import { mapAppData, AppData, AppRestaurant } from './snackspert';
import lijst from '../assets/restaurants.json';

/**
 * De restaurantlijst die in de app zelf is meegeleverd.
 *
 * Bedoeld voor de allereerste start. Er is dan nog geen cache, en lukt het
 * ophalen niet — geen bereik, of de site die weigert — dan stond er vroeger
 * alleen "Laden mislukt". Nu ziet iemand meteen restaurants.
 *
 * Deze kopie is van het moment waarop hij werd bijgewerkt, dus hij loopt
 * achter. Dat geeft niet: zodra het ophalen wél lukt wordt hij vervangen, en
 * een lijst van vorige maand is oneindig veel beter dan een leeg scherm.
 *
 * Bijwerken gaat met scripts/ververs-meegeleverde-lijst.sh.
 *
 * Apart van snackspert.ts gehouden omdat alleen dit bestand de JSON inleest;
 * zo hoeven de tests van de omzetting er niets van te weten.
 */
export function meegeleverdeLijst(): AppData | null {
  try {
    return mapAppData(lijst as unknown as AppRestaurant[]);
  } catch {
    // Zou niet moeten kunnen, maar een kapotte kopie mag het opstarten nooit
    // in de weg zitten.
    return null;
  }
}
