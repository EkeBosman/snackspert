# Voor de websitebouwer — waarom de app zoveel aanvragen doet

Kort antwoord op de vraag: **ja, dat klopt.** De app doet bij een eerste start
bijna achthonderd aanvragen aan snackspert.nl. Dat is geen bijwerking maar een
gevolg van hoe hij is gebouwd, en het is op te lossen.

Dit document legt uit hoeveel het precies is, waarom, en wat de twee opties
zijn. De tweede is de echte oplossing en kost aan jouw kant ongeveer een uur.

---

## Wat de app nu doet, per gebruiker

Bij een **eerste start** (nog niets in de cache):

| Wat | Aanvragen | Per stuk | Totaal |
|---|---|---|---|
| De restaurantlijst, 200 per pagina | 4 | ~300 kB | ~1,2 MB |
| `/wp-json/wp/v2/restaurant` voor de id's | 8 | klein | — |
| Eén pagina per categorie en dieet | 22 | 50–300 kB | ~2 MB |
| **Eén recensiepagina per restaurant** | **tot 761** | **~43 kB** | **~33 MB** |

Samen: ongeveer **795 aanvragen en 35 MB** per gebruiker die de app voor het
eerst opent.

Bij een **tweede start** is het ongeveer twaalf aanvragen: de cache houdt alles
vast en alleen nieuwe recensies worden opgehaald.

Dat verklaart wat jullie zagen. Een gewone bezoeker op de site haalt één pagina
op. Na de aankondiging openden duizenden mensen de app tegelijk, allemaal voor
het eerst — en dat is een heel ander soort verkeer.

---

## Waarom die 761 recensiepagina's

De app toont per zaak een sterrenbeoordeling. Die staat nergens anders dan in
de recensietekst zelf, als ⭐-tekens.

Nagegaan en niet beschikbaar:

- `/wp-json/wp/v2/restaurant` geeft `content` leeg terug
- `acf` is leeg op elk restaurant-object
- er bestaat geen `type_food`-taxonomie in de REST API
- de Yoast-beschrijving is voor alle restaurants dezelfde auteursbio
- `/restaurant/feed/` is geen feed

Daarom haalt de app elke recensiepagina apart op en leest de sterren uit de
HTML. Hetzelfde geldt voor de categorieën: die bestaan alleen als filter op
`/restaurants/`, dus vraagt de app één gefilterde pagina per categorie op.

Het is een omweg omdat er geen directe weg was. Maar die kun je maken.

---

## Oplossing 1 — cachen (snel, aan jullie kant)

Elke gebruiker vraagt **exact dezelfde** pagina's op. Dezelfde 761 recensies,
dezelfde 22 categoriepagina's, dezelfde lijst. Een paginacache maakt die vrijwel
gratis: de eerste bezoeker genereert hem, de rest krijgt hem uit het geheugen.

Belangrijk daarbij: de app vraagt URL's **met queryparameters** op, zoals
`/restaurants/?_per_page=200` en `/restaurants/?_category=hamburger&_per_page=200`.
Veel cacheplugins slaan URL's met parameters standaard over. Juist die moeten
mee, anders cach je het makkelijke deel en niet het zware.

Dit helpt direct en vermindert de belasting met orden van grootte. Maar het
dataverkeer blijft: 35 MB per nieuwe gebruiker, ook uit een cache.

---

## Oplossing 2 — één endpoint (de echte oplossing)

Geef de app één JSON-adres met alles wat hij nodig heeft. Dan gaat hij van
**795 aanvragen naar 1**, en van 35 MB naar ongeveer 300 kB.

Dit is ongeveer een uur werk en lost het probleem definitief op — ook voor elke
volgende lancering.

### Wat de app nodig heeft, per restaurant

| Veld | Nu vandaan | Opmerking |
|---|---|---|
| `slug` | lijstpagina | de sleutel waarop alles draait |
| `titel` | lijstpagina | |
| `link` | REST API | |
| `adres` | lijstpagina | volledig, inclusief land |
| `foto` | lijstpagina | de URL uit `background-image` |
| `lat` / `lng` | `restaurantLocations` | |
| `sterren` | **761 losse pagina's** | aantal ⭐ in de recensie, 0–5 |
| `categorieen` | **22 gefilterde pagina's** | slugs, bijv. `["hamburger"]` |
| `dieten` | 2 gefilterde pagina's | `["vega"]` of `["vegan"]` |

### Voorbeeld

```php
<?php
/**
 * Eén endpoint met alles wat de Snackspert-app nodig heeft.
 *
 * De app doet nu bijna 800 aanvragen per nieuwe gebruiker, vooral omdat de
 * sterrenbeoordeling alleen uit de recensiepagina te halen is. Hiermee wordt
 * dat één aanvraag.
 *
 * In functions.php van het thema, of als kleine eigen plugin.
 */

add_action('rest_api_init', function () {
    register_rest_route('snackspert/v1', '/app', [
        'methods'             => 'GET',
        'permission_callback' => '__return_true',
        'callback'            => 'snackspert_app_data',
    ]);
});

function snackspert_app_data() {
    // Een dag cachen: de app vraagt hem bij elke eerste start op, en de
    // inhoud verandert hooguit een paar keer per week.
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
        // LET OP: vul hier in waar de recensietekst werkelijk staat. In de
        // gerenderde pagina zit hij in <div class="text">, maar post_content
        // is leeg — dus het is een meta- of ACF-veld.
        $tekst = get_post_meta($p->ID, 'VUL_HIER_HET_VELD_IN', true);

        $uit[] = [
            'slug'         => $p->post_name,
            'titel'        => html_entity_decode(get_the_title($p)),
            'link'         => get_permalink($p),
            'adres'        => get_post_meta($p->ID, 'VUL_HIER_HET_ADRESVELD_IN', true),
            'foto'         => get_the_post_thumbnail_url($p, 'medium_large') ?: '',
            'lat'          => (float) get_post_meta($p->ID, 'VUL_HIER_LAT_IN', true),
            'lng'          => (float) get_post_meta($p->ID, 'VUL_HIER_LNG_IN', true),
            'sterren'      => snackspert_tel_sterren($tekst),
            'categorieen'  => wp_list_pluck(wp_get_post_terms($p->ID, 'type_food'), 'slug'),
            'dieten'       => wp_list_pluck(wp_get_post_terms($p->ID, 'diet'), 'slug'),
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
    $vol   = preg_match_all('/\x{2B50}|\x{2605}/u', $tekst);
    $half  = preg_match('/\x{00BD}|&frac12;/u', $tekst) ? 0.5 : 0;
    $totaal = $vol + $half;

    return $totaal > 0 && $totaal <= 5 ? $totaal : 0;
}

// De cache legen zodra er een recensie bijkomt of verandert.
add_action('save_post_restaurant', function () {
    delete_transient('snackspert_app_data');
});
```

### Twee dingen om op te letten

**De taxonomie-namen.** Ik heb `type_food` en `diet` aangehouden, want zo heten
de filters op `/restaurants/`. Klopt dat niet, pas ze dan aan — of stuur me de
uitvoer van `/wp-json/wp/v2/taxonomies`, dan kijk ik mee.

**Waar de recensietekst staat.** Dat weet ik niet: `post_content` is leeg en het
`acf`-veld komt leeg terug in de REST API. Jij weet waar het thema hem vandaan
haalt. Alleen die ene regel moet kloppen, de rest werkt dan vanzelf.

---

## Wat ik aan mijn kant al heb gedaan

Niet alles lag aan de hoeveelheid. Vandaag aangepast:

- de lijst wordt per 200 opgehaald in plaats van alles in één keer (dat liep in
  een time-out en gaf 504's)
- de categorieën worden niet meer allemaal tegelijk opgehaald, maar één voor
  één met anderhalve seconde ertussen — eerst waren dat 22 gelijktijdige
  aanvragen, wat er van buitenaf uitzag als scrapen
- de app identificeert zich nu eerlijk als `Snackspert-app/1.0` in plaats van
  zich voor te doen als Safari

Dat laatste is waar de blokkade op afging: de User-Agent die de app gebruikte
staat op blokkeerlijsten. Alle andere kwamen er gewoon doorheen.

**Verzoek:** laat `Snackspert-app/1.0` expliciet door in de firewall, zodat het
verkeer van de app herkenbaar is in de logs en niet per ongeluk opnieuw
geblokkeerd wordt.

Komt dat endpoint er, dan is al het bovenstaande sowieso geen punt meer — dan
is het één aanvraag per gebruiker.
