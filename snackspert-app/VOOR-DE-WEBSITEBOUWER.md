# Eén endpoint voor de Snackspert-app

## Waarom

De app doet bij een eerste start ongeveer **795 aanvragen** aan snackspert.nl
en haalt daarbij zo'n 35 MB op. Verreweg het grootste deel daarvan is **één
recensiepagina per restaurant** — 761 stuks van ongeveer 43 kB — en die worden
alleen opgehaald om er de sterrenbeoordeling uit te lezen.

Dat is zo gebouwd omdat die beoordeling nergens anders te krijgen is:

- `/wp-json/wp/v2/restaurant` geeft `content` leeg terug
- `acf` is leeg op elk restaurant-object
- er bestaat geen `type_food`-taxonomie in de REST API
- de Yoast-beschrijving is bij elk restaurant dezelfde auteursbio
- `/restaurant/feed/` is geen feed

Hetzelfde geldt voor de categorieën: die bestaan alleen als filter op
`/restaurants/`, dus vraagt de app één gefilterde pagina per categorie op. Dat
zijn er nog eens 22.

Bij een tweede start is het ongeveer twaalf aanvragen — dan zit alles in de
cache van de app. Het gaat dus puur om nieuwe gebruikers, en na een
aankondiging zijn dat er veel tegelijk.

**Met één endpoint gaat dit van 795 aanvragen naar 1, en van 35 MB naar
ongeveer 300 kB.**

---

## Wat de app nodig heeft

Per restaurant, in één JSON-lijst:

| Veld | Wat erin hoort |
|---|---|
| `slug` | de slug van het restaurant — de sleutel waar alles op draait |
| `titel` | de naam |
| `link` | de permalink |
| `adres` | het volledige adres, inclusief land bij buitenlandse zaken |
| `foto` | URL van de afbeelding |
| `lat` / `lng` | coördinaten als getal |
| `sterren` | aantal ⭐ in de recensie, 0 tot 5, halve ster als `.5` |
| `categorieen` | slugs, bijvoorbeeld `["hamburger", "snackbar"]` |
| `dieten` | `["vega"]`, `["vegan"]`, of leeg |

---

## De code

In `functions.php` van het thema, of als kleine eigen plugin.

```php
<?php
/**
 * Eén endpoint met alles wat de Snackspert-app nodig heeft.
 */

add_action('rest_api_init', function () {
    register_rest_route('snackspert/v1', '/app', [
        'methods'             => 'GET',
        'permission_callback' => '__return_true',
        'callback'            => 'snackspert_app_data',
    ]);
});

function snackspert_app_data() {
    // Een dag cachen: de inhoud verandert hooguit een paar keer per week.
    $cache = get_transient('snackspert_app_data');
    if ($cache !== false) {
        return rest_ensure_response($cache);
    }

    $posts = get_posts([
        'post_type'   => 'restaurant',
        'post_status' => 'publish',
        'numberposts' => -1,
    ]);

    $uit = [];
    foreach ($posts as $p) {
        $tekst = get_post_meta($p->ID, 'RECENSIE_VELD', true);          // ① 

        $uit[] = [
            'slug'        => $p->post_name,
            'titel'       => html_entity_decode(get_the_title($p)),
            'link'        => get_permalink($p),
            'adres'       => get_post_meta($p->ID, 'ADRES_VELD', true),  // ②
            'foto'        => get_the_post_thumbnail_url($p, 'medium_large') ?: '',
            'lat'         => (float) get_post_meta($p->ID, 'LAT_VELD', true),  // ③
            'lng'         => (float) get_post_meta($p->ID, 'LNG_VELD', true),  // ③
            'sterren'     => snackspert_tel_sterren($tekst),
            'categorieen' => wp_list_pluck(wp_get_post_terms($p->ID, 'type_food'), 'slug'),  // ④
            'dieten'      => wp_list_pluck(wp_get_post_terms($p->ID, 'diet'), 'slug'),       // ④
        ];
    }

    set_transient('snackspert_app_data', $uit, DAY_IN_SECONDS);
    return rest_ensure_response($uit);
}

/** Tel de sterren in een recensietekst. Halve ster telt als 0,5. */
function snackspert_tel_sterren($tekst) {
    if (!is_string($tekst) || $tekst === '') {
        return 0;
    }
    $vol    = preg_match_all('/\x{2B50}|\x{2605}/u', $tekst);
    $half   = preg_match('/\x{00BD}|&frac12;/u', $tekst) ? 0.5 : 0;
    $totaal = $vol + $half;

    return $totaal > 0 && $totaal <= 5 ? $totaal : 0;
}

// Cache legen zodra er een recensie bijkomt of verandert.
add_action('save_post_restaurant', function () {
    delete_transient('snackspert_app_data');
});
```

---

## Wat jij moet invullen

Vier plekken, gemarkeerd met ① tot ④ in de code hierboven.

### ① `RECENSIE_VELD` — waar staat de recensietekst?

De belangrijkste. Hier worden de sterren uit geteld.

In de gerenderde pagina staat de tekst in `<div class="text">`, maar
`post_content` is leeg en `acf` komt leeg terug via REST. Het is dus een
meta-veld of een ACF-veld dat niet in de API is opengezet. Jij weet waar het
thema hem vandaan haalt.

Is het een ACF-veld, dan kun je ook `get_field('veldnaam', $p->ID)` gebruiken in
plaats van `get_post_meta`.

### ② `ADRES_VELD` — waar staat het adres?

Het volledige adres zoals het op de site getoond wordt, inclusief het land bij
buitenlandse zaken. Bijvoorbeeld `Londenstraat 48, 2000 Antwerpen, België`.

Staat het al goed in één veld, dan is dit klaar. Staat het verspreid over
losse velden, plak ze dan aan elkaar in dezelfde volgorde als op de site.

### ③ `LAT_VELD` en `LNG_VELD` — de coördinaten

Deze bestaan zeker, want ze zitten nu al in de `restaurantLocations`-array op
`/restaurants/`. Kijk waar het thema die vandaan haalt.

### ④ De taxonomie-namen

Ik heb `type_food` en `diet` aangehouden, want zo heten de filterparameters op
`/restaurants/` (`?_category=` gebruikt intern `type_food`). Kloppen die namen
niet, pas ze dan aan.

Zijn het geen taxonomieën maar velden, laat het dan weten — dan pas ik het
voorbeeld aan.

---

## Controleren of het klopt

Open na het plaatsen dit adres in je browser:

```
https://snackspert.nl/wp-json/snackspert/v1/app
```

Je zou een lijst van ruim 750 objecten moeten zien. Loop er een paar langs:

- **`sterren` staat niet overal op 0.** Staat alles op 0, dan is ① niet goed —
  dan wordt er een leeg veld uitgelezen.
- **`adres` is gevuld en compleet**, inclusief land bij buitenlandse zaken.
- **`lat` en `lng` zijn geen 0.**
- **`categorieen` is niet overal leeg.** Staat alles leeg, dan klopt ④ niet.

Klopt dat, dan is het goed. Stuur het adres door, dan zet ik de app erop — dat
kan zonder nieuwe versie in de App Store.

Werkt iets niet, stuur dan één voorbeeldobject uit die lijst. Daaraan zie ik
meteen welk veld mist.
