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
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRestaurants } from '../../hooks/useRestaurants';
import { useFavorites } from '../../contexts/FavoritesContext';
import { useEngagement } from '../../contexts/EngagementContext';
import { useUserLocation } from '../../hooks/useUserLocation';
import { FilterMenu } from '../../components/FilterMenu';
import { LocationFilter } from '../../components/LocationFilter';
import { StarRating } from '../../components/StarRating';
import { bepaalLand, LAND_VLAGGEN } from '../../utils/land';
import { Colors, Spacing, FontSize, BorderRadius, Shadow, MAP_INITIAL_REGION } from '../../constants/theme';
import { groepeer, gebiedOm } from '../../utils/clusters';
import { Restaurant } from '../../types';

interface LandGroep {
  naam: string;
  vlag: string;
  restaurants: Restaurant[];
}

/** Een zaak waarvan vaststaat dat hij op de kaart kan: coördinaten bekend. */
type ZaakOpKaart = Restaurant & { latitude: number; longitude: number };

const PIN_RAND = '#222222';   // antraciet
const PIN_BINNEN = '#FFFFFF'; // wit
const PIN_STIP = '#F4B400';   // goudgeel

/**
 * Custom kaart-pin: witte druppel met antracietrand en een goudgeel stipje.
 * De kop is een cirkel, de punt een 45° gedraaid vierkant; de cirkel dekt de
 * bovenkant van het vierkant af zodat de rand rond de hele vorm doorloopt.
 * Afgevinkt ('geweest') = goudgele vulling met wit stipje.
 */
/*
 * Er zat hier kort een ring om de aangetikte pin. Die is er weer uit.
 *
 * react-native-maps tekent een eigen pin niet live, maar maakt er één keer
 * een afbeelding van. Verandert de pin daarna van vorm of maat, dan moet die
 * afbeelding opnieuw worden gemaakt — en dat ging de ene keer goed en de
 * andere keer niet: de pin bleef soms gewoon weg. Een aanwijzing die je niet
 * kunt vertrouwen is erger dan geen aanwijzing.
 *
 * Welke zaak je hebt aangetikt blijkt al uit de kaart die eronder openklapt.
 */
function MapPin({ bezocht }: { bezocht: boolean }) {
  const vul = bezocht ? PIN_STIP : PIN_BINNEN;
  const stip = bezocht ? PIN_BINNEN : PIN_STIP;
  return (
    <View style={styles.pinWrap}>
      <View style={[styles.pinPunt, { backgroundColor: vul }]} />
      <View style={[styles.pinKop, { backgroundColor: vul }]}>
        <View style={[styles.pinStip, { backgroundColor: stip }]} />
      </View>
    </View>
  );
}

/**
 * Marker met een eigen pin-view.
 *
 * tracksViewChanges moet kort AAN staan, anders tekent Android de custom pin
 * niet (de snapshot wordt dan gemaakt voordat de view klaar is → lege marker).
 * Zodra de pin is uitgelijnd zetten we het uit, want met ~750 markers is
 * permanent tracken funest voor de performance. Bij een wijziging (afvinken)
 * tracken we heel even opnieuw zodat de kleur wordt bijgewerkt.
 */
function RestaurantMarker({
  restaurant,
  bezocht,
  onPress,
}: {
  restaurant: ZaakOpKaart;
  bezocht: boolean;
  onPress: () => void;
}) {
  const [tracks, setTracks] = useState(true);
  const eersteRender = useRef(true);

  useEffect(() => {
    if (eersteRender.current) {
      eersteRender.current = false;
      return; // eerste snapshot regelt onLayout hieronder
    }
    setTracks(true);
    const t = setTimeout(() => setTracks(false), 300);
    return () => clearTimeout(t);
  }, [bezocht]);

  return (
    <Marker
      coordinate={{ latitude: restaurant.latitude, longitude: restaurant.longitude }}
      anchor={{ x: 0.5, y: 1 }}
      tracksViewChanges={tracks}
      onPress={onPress}
    >
      <View onLayout={() => setTracks(false)}>
        <MapPin bezocht={bezocht} />
      </View>
    </Marker>
  );
}

/** Bolletje dat een groep zaken samenvat; tikken zoomt erop in. */
function ClusterMarker({
  latitude,
  longitude,
  aantal,
  onPress,
}: {
  latitude: number;
  longitude: number;
  aantal: number;
  onPress: () => void;
}) {
  const [tracks, setTracks] = useState(true);

  // Groter naarmate er meer in zit, maar begrensd: anders bedekt Amsterdam
  // het halve land.
  const maat = aantal >= 100 ? 54 : aantal >= 25 ? 46 : 38;

  return (
    <Marker
      coordinate={{ latitude, longitude }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
      onPress={onPress}
    >
      <View
        onLayout={() => setTracks(false)}
        style={[styles.cluster, { width: maat, height: maat, borderRadius: maat / 2 }]}
      >
        <Text style={styles.clusterText}>{aantal}</Text>
      </View>
    </Marker>
  );
}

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
  const { request: vraagLocatie } = useUserLocation();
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
   * Wat er daadwerkelijk op de kaart komt te staan.
   *
   * Alles buiten beeld valt af, en wat dicht bij elkaar ligt wordt samengevat
   * tot één bolletje. Tot aan deze wijziging tekende de kaart alle ~770 pins
   * tegelijk, ook die ver buiten beeld — en dat tabblad blijft in leven
   * terwijl je in de lijst zit.
   */
  const groepen = useMemo(
    () => groepeer(restaurantsOpKaart, zichtbaarGebied ?? MAP_INITIAL_REGION, r => r.slug),
    [restaurantsOpKaart, zichtbaarGebied]
  );

  /** Tik je op een bolletje, dan zoomen we in tot het uiteenvalt. */
  const zoomOpCluster = useCallback((leden: ZaakOpKaart[]) => {
    const gebied = gebiedOm(leden);
    if (gebied) mapRef.current?.animateToRegion(gebied, 400);
  }, []);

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
      >
        {groepen.map(groep =>
          groep.leden.length === 1 ? (
            <RestaurantMarker
              key={groep.sleutel}
              restaurant={groep.leden[0]}
              bezocht={isVisited(groep.leden[0].id)}
              onPress={() => setSelectedRestaurant(groep.leden[0])}
            />
          ) : (
            <ClusterMarker
              key={groep.sleutel}
              latitude={groep.latitude}
              longitude={groep.longitude}
              aantal={groep.leden.length}
              onPress={() => zoomOpCluster(groep.leden)}
            />
          )
        )}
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
  cluster: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PIN_STIP,
    borderWidth: 2,
    borderColor: PIN_RAND,
  },
  clusterText: {
    fontWeight: '800',
    color: PIN_RAND,
    fontSize: FontSize.sm,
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
  pinWrap: {
    width: 28,
    height: 30,
    alignItems: 'center',
  },
  pinKop: {
    position: 'absolute',
    top: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PIN_RAND,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.sm,
  },
  pinStip: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pinPunt: {
    position: 'absolute',
    top: 13,
    width: 13,
    height: 13,
    borderWidth: 1.5,
    borderColor: PIN_RAND,
    transform: [{ rotate: '45deg' }],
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
