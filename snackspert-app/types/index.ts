/**
 * TypeScript types voor de Snackspert app
 */

export interface Restaurant {
  id: number;
  naam: string;
  slug: string;
  adres: string;
  stad: string;
  /** Land, voluit zoals de site het schrijft ("Nederland", "België"). */
  land: string;
  tekst: string;
  sterren: number;
  sterrenTekst: string;
  afbeeldingUrl: string;
  paginaUrl: string;
  categorieen: string[];
  /** Dieet-labels: "Vega" en/of "Vegan". Apart van de categorieën. */
  dieten: string[];
  latitude: number | null;
  longitude: number | null;
  /**
   * Wanneer de recensie op de site is gezet, als ISO-datum. Alleen gevuld als
   * het endpoint hem meestuurt; anders null, en dan sorteert de lijst op naam.
   */
  datum: string | null;
}

export interface RestaurantSummary {
  id: number;
  naam: string;
  slug: string;
  paginaUrl: string;
  afbeeldingUrl: string;
  categorieen: string[];
}

export interface WPRestaurant {
  id: number;
  title: { rendered: string };
  slug: string;
  link: string;
  content: { rendered: string };
  featured_media: number;
  // Custom taxonomy terms (indien beschikbaar)
  'restaurant-categorie'?: number[];
  // ACF fields (indien beschikbaar)
  acf?: {
    locatie?: {
      lat?: number;
      lng?: number;
      address?: string;
    };
    adres?: string;
    sterren?: number;
    [key: string]: unknown;
  };
}

export interface WPTaxonomyTerm {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export type FoodCategory = typeof import('../constants/theme').FOOD_CATEGORIES[number];

export interface FilterState {
  categorieen: string[];
  /** Vega/Vegan — een eigen filter, niet vermengd met de categorieën. */
  dieten: string[];
  zoekterm: string;
  locatie: string;
  minimumSterren: number;
}
