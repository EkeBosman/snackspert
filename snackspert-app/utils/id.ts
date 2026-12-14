/**
 * Een stabiel nummer per restaurant, afgeleid van de slug.
 *
 * Waarom niet het id van WordPress: dat komt uit een aparte aanvraag, en als
 * die mislukt kreeg élk restaurant id 0. De app navigeert op dat nummer, dus
 * dan opende elke zaak dezelfde pagina — de eerste uit de lijst. Precies wat
 * gebruikers meldden: "hij stuurt me altijd naar dezelfde frietzaak".
 *
 * De slug staat altijd in de lijst, verandert niet, en is uniek. Daarmee is
 * dit nummer dat ook, zonder dat er iets kan mislukken.
 */
export function slugId(slug: string): number {
  // FNV-1a, teruggebracht tot 31 bits zodat het een gewoon positief getal is.
  let hash = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    hash ^= slug.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 1) || 1;
}
