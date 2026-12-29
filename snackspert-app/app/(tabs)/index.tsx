import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  Modal,
  FlatList,
  Platform,
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRestaurants } from '../../hooks/useRestaurants';
import { useFavorites } from '../../contexts/FavoritesContext';
import { useEngagement } from '../../contexts/EngagementContext';
import { useUserLocation } from '../../hooks/useUserLocation';
import { afstandKm } from '../../utils/afstand';
import { useIsFocused } from '@react-navigation/native';
import { meldFout, spoor } from '../../services/foutmelding';
import { FilterMenu } from '../../components/FilterMenu';
import { LocationFilter } from '../../components/LocationFilter';
import { StarRating } from '../../components/StarRating';
import { bepaalLand, LAND_VLAGGEN } from '../../utils/land';
import { Colors, Spacing, FontSize, BorderRadius, Shadow, MAP_INITIAL_REGION } from '../../constants/theme';
import { Restaurant } from '../../types';

interface LandGroep {
  naam: string;
  vlag: string;
  restaurants: Restaurant[];
}

/** Een zaak waarvan vaststaat dat hij op de kaart kan: coördinaten bekend. */
type ZaakOpKaart = Restaurant & { latitude: number; longitude: number };

const PIN_RAND = '#222222';   // antraciet
const PIN_STIP = '#F4B400';   // goudgeel

/**
 * De pin als kant-en-klare afbeelding.
 *
 * Hiervoor tekende de app elke pin als een eigen view, en maakte
 * react-native-maps daar per marker een foto van. Met ~770 markers zijn dat
 * 770 foto's bij het opstarten, en opnieuw zodra er iets verandert. Dat was
 * de reden dat de kaart traag aanvoelde, dat pins leeg bleven en dat ze soms
 * op de verkeerde plek stonden voordat de foto klaar was.
 *
 * Een afbeelding hoeft niet gefotografeerd te worden. Alle markers verwijzen
 * naar hetzelfde bestand, dus het kost één keer laden in plaats van 770 keer
 * tekenen. De bestanden komen uit scripts/maak-pin-afbeeldingen.py.
 */
const PIN_GEWOON = require('../../assets/pin.png');
const PIN_BEZOCHT = require('../../assets/pin-bezocht.png');

/**
 * Eén marker per zaak, en ze blijven allemaal staan.
 *
 * Er zat hier clustering: zaken dicht bij elkaar werden samengevat tot één
 * bolletje. Dat is er weer uit. Het rooster verschoof bij elke zoomstap,
 * waardoor markers verdwenen, opnieuw verschenen en zichtbaar verspringen —
 * en de laag waarmee React Native markers beheert liep erop stuk:
 *
 *   NSRangeException — index 45 beyond bounds [0 .. 43]
 *
 * Nu verandert de verzameling markers nooit meer. Er komt er niet één bij en
 * er gaat er niet één af zolang de filters gelijk blijven, dus er valt ook
 * niets te verspringen.
 */
const RestaurantMarker = React.memo(function RestaurantMarker({
  restaurant,
  bezocht,
  onPress,
}: {
  restaurant: ZaakOpKaart;
  bezocht: boolean;
  /**
   * Krijgt de zaak mee in plaats van hem al te kennen. Zo kan de aanroeper één
   * vaste functie doorgeven in plaats van er per pin een te maken — en dat is
   * het verschil tussen een werkende React.memo en eentje die nooit aanslaat.
   */
  onPress: (zaak: ZaakOpKaart) => void;
}) {
  const druk = useCallback(() => onPress(restaurant), [onPress, restaurant]);
  return (
    <Marker
      coordinate={{ latitude: restaurant.latitude, longitude: restaurant.longitude }}
      anchor={{ x: 0.5, y: 1 }}
      image={bezocht ? PIN_BEZOCHT : PIN_GEWOON}
      // Niets te volgen: een afbeelding verandert niet uit zichzelf. Dit stond
      // aan voor de zelfgetekende pin en kostte doorlopend rekenwerk.
      tracksViewChanges={false}
      onPress={druk}
    />
  );
});

export default function MapScreen() {
  const {
    restaurants,
    filteredRestaurants,
    isLoading,
    isLoadingDetails,
    termenLaden,
    loadingProgress,
    error,
    filters,
    setFilters,
    setLocatie,
    beschikbareCategorieen,
    beschikbareDieten,
    beschikbareSteden,
    refresh,
  } = useRestaurants();
  const { isFavorite, toggleFavorite, isVisited, toggleVisited } = useFavorites();
  const { markActie } = useEngagement();
  const { coords: mijnLocatie, request: vraagLocatie } = useUserLocation();
  const mapRef = useRef<MapView>(null);
  const insets = useSafeAreaInsets();
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [landMenuOpen, setLandMenuOpen] = useState(false);

  // Alleen restaurants met coördinaten tonen op de kaart.
  const restaurantsOpKaart = useMemo(
    () =>
      // Met een typepredicaat in plaats van een losse filter: daarna weet
      // TypeScript dat deze zaken écht coördinaten hebben, en zijn de
      // uitroeptekens verderop niet meer nodig.
      filteredRestaurants.filter(
        (r): r is ZaakOpKaart =>
          typeof r.latitude === 'number' && typeof r.longitude === 'number'
      ),
    [filteredRestaurants]
  );

  // Restaurants groeperen per land (voor het landen-menu).
  const landen = useMemo(() => {
    const map = new Map<string, LandGroep>();
    for (const r of restaurantsOpKaart) {
      const naam = bepaalLand(r.adres, r.latitude, r.longitude);
      if (!naam) continue;
      if (!map.has(naam)) {
        map.set(naam, { naam, vlag: LAND_VLAGGEN[naam] ?? '🌍', restaurants: [] });
      }
      map.get(naam)!.restaurants.push(r);
    }
    return Array.from(map.values()).sort((a, b) => b.restaurants.length - a.restaurants.length);
  }, [restaurantsOpKaart]);

  /** Breng de kaart naar een verzameling restaurants. */
  const zoomNaar = useCallback((lijst: Restaurant[]) => {
    const coords = lijst
      .filter(r => r.latitude && r.longitude)
      .map(r => ({ latitude: r.latitude!, longitude: r.longitude! }));
    if (coords.length === 0) return;
    if (coords.length === 1) {
      mapRef.current?.animateToRegion(
        { ...coords[0], latitudeDelta: 0.05, longitudeDelta: 0.05 },
        500
      );
    } else {
      mapRef.current?.fitToCoordinates(coords, {
        edgePadding: { top: 80, right: 60, bottom: 180, left: 60 },
        animated: true,
      });
    }
  }, []);

  // Alleen bij een stadskeuze verplaatst de kaart zich: dat is zelf een "breng
  // me daarheen". Bij een categorie, dieet of sterrenfilter blijft de kaart
  // staan waar je kijkt — anders zou elke filterkeuze je uitzoomen naar het
  // hele land, en dat wil je juist niet terwijl je een buurt aan het bekijken
  // bent.
  const eersteStadRun = useRef(true);
  useEffect(() => {
    if (eersteStadRun.current) {
      eersteStadRun.current = false;
      return;
    }
    if (!filters.locatie) return;
    zoomNaar(restaurantsOpKaart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.locatie]);

  // Blijft de kaart staan, dan kan een filter alles buiten beeld duwen. Zonder
  // uitleg lijkt de kaart dan stuk, dus we bieden één tik aan om er wel naartoe
  // te gaan — in plaats van het ongevraagd te doen.
  const [zichtbaarGebied, setZichtbaarGebied] = useState<Region | null>(null);

  /**
   * Het zichtbare gebied pas bijwerken als de kaart stilligt.
   *
   * Bij knijpen om in te zoomen vuurt de kaart dit meerdere keren achter
   * elkaar af. Elke keer wordt het rooster opnieuw bepaald, en bij een
   * zoomstap betekent dat: alle markers weg, alle markers terug. Dat is
   * precies het gewissel waar de kaartlaag van React Native op stukliep.
   *
   * Met deze pauze levert één zoombeweging één herberekening op in plaats van
   * een handvol. Een kwart seconde is kort genoeg om niet traag te voelen.
   */
  /**
   * Eén vaste functie voor alle pins samen.
   *
   * Hiervoor kreeg elke pin zijn eigen `() => setSelectedRestaurant(r)`. Die is
   * bij elke tekenbeurt nieuw, dus de React.memo om de pin heen zag telkens een
   * gewijzigde eigenschap en tekende hem opnieuw. Alle 765, bij elke
   * zoombeweging.
   */
  const kiesZaak = useCallback((zaak: ZaakOpKaart) => setSelectedRestaurant(zaak), []);

  /**
   * De pins, één keer opgebouwd en daarna hergebruikt.
   *
   * Zonder dit maakt React bij elke zoombeweging 765 nieuwe elementen aan —
   * alleen maar omdat het scherm opnieuw tekent om de teller in de balk bij te
   * werken. Nu gebeurt dat alleen nog als de lijst verandert of als je een
   * zaak afvinkt, en dat is precies wanneer het hoort.
   */
  const pins = useMemo(
    () =>
      restaurantsOpKaart.map(restaurant => (
        <RestaurantMarker
          key={restaurant.slug}
          restaurant={restaurant}
          bezocht={isVisited(restaurant.id)}
          onPress={kiesZaak}
        />
      )),
    [restaurantsOpKaart, isVisited, kiesZaak]
  );

  /**
   * Meten of de kaart daadwerkelijk tekent.
   *
   * Zes melders op vier merken zien een leeg vlak waar de kaart hoort te
   * staan, terwijl de lijst gewoon werkt. Redeneren heeft ons vorige week de
   * verkeerde kant op gestuurd, dus laten we de app het zelf vertellen.
   */
  const kaartKlaar = useRef(false);
  const kaartGetekend = useRef(false);
  const kaartMaat = useRef({ breedte: 0, hoogte: 0 });
  const alGemeld = useRef(false);
  const inBeeld = useIsFocused();

  useEffect(() => {
    // Alleen meten terwijl dit tabblad echt in beeld staat. De eerste versie
    // startte de klok zodra de pins binnen waren, en meldde dus ook kaarten
    // die niemand bekeek: de eerste melding kwam van iemand die in de lijst
    // een recensie zat te lezen.
    if (!inBeeld || alGemeld.current) return;
    if (restaurantsOpKaart.length === 0) return;

    const timer = setTimeout(() => {
      if (kaartGetekend.current || alGemeld.current) return;
      alGemeld.current = true;
      meldFout(
        new Error(
          kaartKlaar.current
            ? 'Kaart aangemaakt maar nooit getekend'
            : 'Kaart is niet eens aangemaakt'
        ),
        'kaart-blijft-leeg',
        {
          aangemaakt: kaartKlaar.current,
          getekend: kaartGetekend.current,
          // Een kaart zonder afmetingen wordt wel aangemaakt maar tekent
          // nooit, en vraagt ook nooit tegels op. Dat past op nul aanvragen
          // bij Google.
          breedte: kaartMaat.current.breedte,
          hoogte: kaartMaat.current.hoogte,
          pins: restaurantsOpKaart.length,
          platform: Platform.OS,
          platformVersie: String(Platform.Version),
        }
      );
    }, 12000);
    return () => clearTimeout(timer);
  }, [inBeeld, restaurantsOpKaart.length]);

  const gebiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gebiedGewijzigd = useCallback((gebied: Region) => {
    if (gebiedTimer.current) clearTimeout(gebiedTimer.current);
    gebiedTimer.current = setTimeout(() => setZichtbaarGebied(gebied), 250);
  }, []);

  useEffect(() => () => {
    if (gebiedTimer.current) clearTimeout(gebiedTimer.current);
  }, []);

  const heeftFilter =
    filters.categorieen.length > 0 ||
    filters.dieten.length > 0 ||
    filters.minimumSterren > 0 ||
    !!filters.locatie ||
    !!filters.zoekterm;

  const aantalInBeeld = useMemo(() => {
    if (!zichtbaarGebied) return restaurantsOpKaart.length;
    const { latitude, longitude, latitudeDelta, longitudeDelta } = zichtbaarGebied;
    const halveHoogte = latitudeDelta / 2;
    const halveBreedte = longitudeDelta / 2;
    return restaurantsOpKaart.filter(
      r =>
        Math.abs(r.latitude! - latitude) <= halveHoogte &&
        Math.abs(r.longitude! - longitude) <= halveBreedte
    ).length;
  }, [restaurantsOpKaart, zichtbaarGebied]);

  const buitenBeeld = heeftFilter && restaurantsOpKaart.length > 0 && aantalInBeeld === 0;

  /**
   * Bij het openen meteen naar de buurt van de gebruiker.
   *
   * Heel Nederland in beeld zegt weinig: je ziet een land vol pins en moet
   * zelf gaan zoeken waar je bent. Dit vraagt eenmalig de locatie en zoomt
   * daarnaartoe.
   *
   * Met één voorbehoud: alleen als er ook echt iets in de buurt staat. Zit je
   * in Spanje, dan zou inzoomen een lege kaart opleveren, en dan is het
   * landelijke beeld nuttiger. Gebeurt er niets — geweigerd, mislukt, of niets
   * in de buurt — dan blijft alles zoals het was.
   *
   * Let op de opsplitsing in twee effecten. In één effect stond de lijst met
   * zaken bij de afhankelijkheden, en die verandert terwijl de app nog laadt.
   * Het effect werd dan opnieuw opgezet terwijl we op de locatie wachtten, het
   * opruimen brak het antwoord af, en de vlag hierboven stond al — dus het
   * gebeurde nooit meer. Vandaar: vragen staat los van gebruiken.
   */
  // Vraag de locatie één keer bij het openen. Los van de gegevens, want die
  // blijven nog even binnendruppelen en dat mag dit niet onderbreken.
  useEffect(() => {
    void vraagLocatie();
  }, [vraagLocatie]);

  const beginZoomGedaan = useRef(false);
  useEffect(() => {
    if (beginZoomGedaan.current) return;
    // Allebei nodig: zonder zaken weten we niet of er iets in de buurt is.
    if (!mijnLocatie || restaurantsOpKaart.length === 0) return;
    beginZoomGedaan.current = true;

    const dichtstbij = Math.min(
      ...restaurantsOpKaart.map(r =>
        afstandKm(mijnLocatie.latitude, mijnLocatie.longitude, r.latitude, r.longitude)
      )
    );
    // Niets in de buurt (in het buitenland bijvoorbeeld): dan is het
    // landelijke beeld nuttiger dan een lege kaart.
    if (dichtstbij > 60) return;

    mapRef.current?.animateToRegion(
      {
        latitude: mijnLocatie.latitude,
        longitude: mijnLocatie.longitude,
        latitudeDelta: 0.09,
        longitudeDelta: 0.09,
      },
      600
    );
  }, [mijnLocatie, restaurantsOpKaart]);

  const handleCalloutPress = (restaurant: Restaurant) => {
    router.push({
      pathname: '/restaurant/[id]',
      params: {
        // De slug, niet het nummer: die is altijd uniek en komt nooit uit een
        // aanvraag die kan mislukken.
        id: restaurant.slug,
        lat: restaurant.latitude?.toString() ?? '',
        lng: restaurant.longitude?.toString() ?? '',
      },
    });
  };

  const handleSelectLand = (groep: LandGroep) => {
    setLandMenuOpen(false);
    setSelectedRestaurant(null);
    zoomNaar(groep.restaurants);
  };

  const handleMyLocation = async () => {
    const c = await vraagLocatie();
    if (c) {
      mapRef.current?.animateToRegion(
        { latitude: c.latitude, longitude: c.longitude, latitudeDelta: 0.08, longitudeDelta: 0.08 },
        500
      );
    }
  };

  // Volledig laadscherm alleen bij de allereerste keer, zolang er nog geen
  // (gecachte) restaurants zijn om te tonen.
  if (isLoading && filteredRestaurants.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>Restaurants laden...</Text>
      </View>
    );
  }

  // Laden mislukt en niets (uit cache) om te tonen: fout + opnieuw proberen.
  if (error && restaurants.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.errorEmoji}>📡</Text>
        <Text style={styles.loadingText}>Laden mislukt</Text>
        <Text style={styles.errorDetail}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={refresh} activeOpacity={0.8}>
          <Text style={styles.retryText}>Opnieuw proberen</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const favorietGeselecteerd = selectedRestaurant ? isFavorite(selectedRestaurant.id) : false;
  const bezochtGeselecteerd = selectedRestaurant ? isVisited(selectedRestaurant.id) : false;

  return (
    <View style={styles.container}>
      {/* Filter-balk */}
      <View style={styles.filterBar}>
        <FilterMenu
          filters={filters}
          setFilters={setFilters}
          beschikbareCategorieen={beschikbareCategorieen}
          beschikbareDieten={beschikbareDieten}
        />
        <LocationFilter
          value={filters.locatie}
          onSelect={setLocatie}
          beschikbareSteden={beschikbareSteden}
        />
        <Text style={styles.infoText} numberOfLines={1}>
          {restaurantsOpKaart.length} op de kaart
        </Text>
        {isLoadingDetails && loadingProgress.total > 0 && (
          <View style={styles.loadingBadge}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={styles.loadingSmall}>
              {loadingProgress.loaded}/{loadingProgress.total}
            </Text>
          </View>
        )}
      </View>

      {(isLoadingDetails && filters.minimumSterren > 0) ||
        (termenLaden && (filters.categorieen.length > 0 || filters.dieten.length > 0)) && (
        <Text style={styles.filterWaarschuwing}>
          Nog niet alles is ingeladen — er komen nog pins bij.
        </Text>
      )}

      {/* Alles weggefilterd buiten dit kaartbeeld: aanbieden, niet opdringen. */}
      {buitenBeeld && (
        <TouchableOpacity
          style={styles.buitenBeeldBalk}
          onPress={() => zoomNaar(restaurantsOpKaart)}
          activeOpacity={0.8}
        >
          <Ionicons name="locate-outline" size={15} color={Colors.text} />
          <Text style={styles.buitenBeeldText}>
            {restaurantsOpKaart.length === 1
              ? '1 resultaat, buiten dit gebied'
              : `${restaurantsOpKaart.length} resultaten, buiten dit gebied`}
          </Text>
          <Text style={styles.buitenBeeldActie}>Toon</Text>
        </TouchableOpacity>
      )}

      {/* Kaart */}
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={styles.map}
        initialRegion={MAP_INITIAL_REGION}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass
        mapType="standard"
        onRegionChangeComplete={gebiedGewijzigd}
        onMapReady={() => {
          kaartKlaar.current = true;
          spoor('kaart-aangemaakt');
        }}
        // Alleen Android: vuurt zodra de kaart echt getekend is. Blijft dit
        // uit terwijl de kaart wel is aangemaakt, dan wordt hij opgebouwd maar
        // krijgt hij geen tegels — wat een geweigerde sleutel precies doet.
        onMapLoaded={() => {
          kaartGetekend.current = true;
          spoor('kaart-getekend', {
            breedte: kaartMaat.current.breedte,
            hoogte: kaartMaat.current.hoogte,
          });
        }}
        onLayout={e => {
          const { width, height } = e.nativeEvent.layout;
          kaartMaat.current = { breedte: Math.round(width), hoogte: Math.round(height) };
        }}
      >
        {pins}
      </MapView>

      {/* Zwevende knoppen (verspringen naar boven als de popup open is) */}
      <View style={[styles.controls, { bottom: insets.bottom + (selectedRestaurant ? 150 : 30) }]}>
        <TouchableOpacity style={styles.controlKnop} onPress={handleMyLocation} activeOpacity={0.8}>
          <Ionicons name="locate" size={22} color={Colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.controlKnop}
          onPress={() => setLandMenuOpen(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="earth" size={22} color={Colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Landen-menu */}
      <Modal
        visible={landMenuOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setLandMenuOpen(false)}
      >
        <View style={[styles.landModal, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.landHeader}>
            <Text style={styles.landTitel}>Landen</Text>
            <TouchableOpacity onPress={() => setLandMenuOpen(false)}>
              <Ionicons name="close" size={26} color={Colors.text} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={landen}
            keyExtractor={item => item.naam}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.landRij}
                onPress={() => handleSelectLand(item)}
                activeOpacity={0.7}
              >
                <Text style={styles.landVlag}>{item.vlag}</Text>
                <Text style={styles.landNaam}>{item.naam}</Text>
                <Text style={styles.landAantal}>{item.restaurants.length}</Text>
                <Ionicons name="chevron-forward" size={18} color={Colors.textLight} />
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <Text style={styles.landLeeg}>Landen worden geladen...</Text>
            }
          />
        </View>
      </Modal>

      {/* Geselecteerd restaurant preview */}
      {selectedRestaurant && (
        <TouchableOpacity
          style={[styles.preview, { bottom: insets.bottom + Spacing.xl }]}
          onPress={() => handleCalloutPress(selectedRestaurant)}
          activeOpacity={0.9}
        >
          {selectedRestaurant.afbeeldingUrl ? (
            <Image
              source={{ uri: selectedRestaurant.afbeeldingUrl }}
              style={styles.previewThumb}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.previewThumbPlaceholder}>
              <Text style={styles.previewThumbEmoji}>🍟</Text>
            </View>
          )}

          <View style={styles.previewContent}>
            <Text style={styles.previewNaam} numberOfLines={1}>
              {selectedRestaurant.naam}
            </Text>
            <StarRating rating={selectedRestaurant.sterren} size="sm" />
            {selectedRestaurant.adres ? (
              <Text style={styles.previewAdres} numberOfLines={1}>
                {selectedRestaurant.adres}
              </Text>
            ) : null}
          </View>

          <View style={styles.previewActies}>
            <TouchableOpacity
              onPress={() => { toggleVisited(selectedRestaurant.id); markActie(); }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <Ionicons
                name={bezochtGeselecteerd ? 'checkmark-circle' : 'checkmark-circle-outline'}
                size={26}
                color={bezochtGeselecteerd ? Colors.success : Colors.textLight}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { toggleFavorite(selectedRestaurant.id); markActie(); }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <Ionicons
                name={favorietGeselecteerd ? 'heart' : 'heart-outline'}
                size={26}
                color={favorietGeselecteerd ? Colors.error : Colors.textLight}
              />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  map: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    gap: Spacing.lg,
  },
  loadingText: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
  },
  errorEmoji: {
    fontSize: 44,
  },
  errorDetail: {
    fontSize: FontSize.sm,
    color: Colors.textLight,
    textAlign: 'center',
    paddingHorizontal: Spacing.xl,
  },
  retryButton: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
  },
  retryText: {
    color: Colors.textOnPrimary,
    fontWeight: '700',
    fontSize: FontSize.md,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  filterWaarschuwing: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
    fontSize: FontSize.xs,
    color: Colors.categoryText,
  },
  buitenBeeldBalk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.categoryBg,
  },
  buitenBeeldText: {
    flex: 1,
    fontSize: FontSize.xs,
    color: Colors.text,
  },
  buitenBeeldActie: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.primaryDark,
  },
  infoText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  loadingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginLeft: 'auto',
  },
  loadingSmall: {
    fontSize: FontSize.xs,
    color: Colors.textLight,
  },
  controls: {
    position: 'absolute',
    right: Spacing.lg,
    gap: Spacing.md,
  },
  controlKnop: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    ...Shadow.lg,
  },
  landModal: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  landHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
  },
  landTitel: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.text,
  },
  landRij: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  landVlag: {
    fontSize: 26,
  },
  landNaam: {
    flex: 1,
    fontSize: FontSize.md,
    color: Colors.text,
    fontWeight: '600',
  },
  landAantal: {
    fontSize: FontSize.sm,
    color: Colors.textLight,
    fontWeight: '600',
  },
  landLeeg: {
    textAlign: 'center',
    color: Colors.textLight,
    paddingVertical: Spacing.xxl,
  },
  preview: {
    position: 'absolute',
    bottom: Spacing.xl,
    left: Spacing.lg,
    right: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    ...Shadow.lg,
  },
  previewThumb: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.md,
    marginRight: Spacing.md,
  },
  previewThumbPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.md,
    marginRight: Spacing.md,
    backgroundColor: Colors.categoryBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewThumbEmoji: {
    fontSize: 30,
  },
  previewContent: {
    flex: 1,
    gap: Spacing.xs,
  },
  previewNaam: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.text,
  },
  previewAdres: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  previewActies: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginLeft: Spacing.sm,
  },
});
