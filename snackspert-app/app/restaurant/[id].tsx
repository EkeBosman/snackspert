import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  Dimensions,
} from 'react-native';
import { useLocalSearchParams, Stack, router } from 'expo-router';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Restaurant } from '../../types';
import { fetchRestaurantDetail } from '../../services/api';
import { StarRating } from '../../components/StarRating';
import { useFavorites } from '../../contexts/FavoritesContext';
import { useRestaurants } from '../../contexts/RestaurantContext';
import { slugId } from '../../utils/id';
import { spoor, meetTraag } from '../../services/foutmelding';
import { openLink } from '../../constants/socials';
import { USER_AGENT } from '../../services/api';
import { useEngagement } from '../../contexts/EngagementContext';
import { Colors, Spacing, BorderRadius, FontSize, Shadow } from '../../constants/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Zet op true om het kaartje op de detailpagina terug te zetten.
const TOON_MINIKAART = true;

export default function RestaurantDetailScreen() {
  // `id` is de slug van het restaurant. Dat heette ooit een nummer, vandaar de
  // naam van het bestand; omdopen zou de route veranderen.
  const { id: slug, lat, lng } = useLocalSearchParams<{ id: string; lat?: string; lng?: string }>();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const { isFavorite, toggleFavorite, isVisited, toggleVisited } = useFavorites();
  const { markActie } = useEngagement();
  const { restaurants } = useRestaurants();
  const restaurantId = slugId(slug ?? '');
  const favoriet = isFavorite(restaurantId);
  const bezocht = isVisited(restaurantId);

  // Coördinaten die het vorige scherm al kende (bespaart een geocoding-call).
  const bekendeLat = lat ? parseFloat(lat) : NaN;
  const bekendeLng = lng ? parseFloat(lng) : NaN;
  const bekendeCoords = !isNaN(bekendeLat) && !isNaN(bekendeLng)
    ? { lat: bekendeLat, lng: bekendeLng }
    : null;

  // Wat de app al weet, staat er meteen: adres, foto, categorieen en dieten
  // komen uit de overzichtspagina en hoeven niet opnieuw opgehaald te worden.
  const bekend = useMemo(() => restaurants.find(r => r.slug === slug), [restaurants, slug]);

  // Breek het ophalen af zodra het scherm sluit. Zonder dit liep het werk door
  // nadat je op terug drukte, en dat hield de app seconden bezig.
  const afbreker = useRef<AbortController | null>(null);

  useEffect(() => {
    afbreker.current = new AbortController();
    spoor('recensie geopend', { slug });
    loadDetail(afbreker.current.signal);
    // Een recensie bekijken telt als betekenisvolle actie.
    markActie();

    return () => {
      // Het opruimen van dit scherm is de hoofdverdachte: er hangt een tweede
      // Google Maps aan. Als dat traag is, zie je dat hier terug.
      const begonnen = Date.now();
      afbreker.current?.abort();
      spoor('recensie gesloten', { slug });
      meetTraag('recensie opruimen', begonnen, 150);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  async function loadDetail(signal?: AbortSignal) {
    if (bekend) {
      setRestaurant(bekend);
      setIsLoading(false);

      // Hebben we de recensie al, dan is er niets op te halen en niets te
      // ontleden. Dat scheelt bij elk tweede bezoek een pagina van 43 kB en
      // het verwerken daarvan op de hoofddraad.
      if (bekend.tekst) return;
    } else {
      setIsLoading(true);
    }
    try {
      // Kent de app het restaurant al, dan hebben we de pagina-URL ook en is
      // er niets op te zoeken. Dat scheelt een aanvraag — en juist die ging bij
      // sommige gebruikers mis.
      let paginaUrl = bekend?.paginaUrl ?? '';

      if (!paginaUrl) {
        const controller = new AbortController();
        signal?.addEventListener('abort', () => controller.abort(), { once: true });
        const timer = setTimeout(() => controller.abort(), 15000);
        let resp: Response;
        try {
          resp = await fetch(
            `https://snackspert.nl/wp-json/wp/v2/restaurant?slug=${encodeURIComponent(slug!)}&_fields=slug,link`,
            {
              signal: controller.signal,
              headers: {
                'User-Agent': USER_AGENT,
              },
            }
          );
        } finally {
          clearTimeout(timer);
        }
        if (!resp.ok) throw new Error('Restaurant niet gevonden');

        // Op slug zoeken geeft een lijst terug; pak de eerste.
        const gevonden = await resp.json();
        paginaUrl = (Array.isArray(gevonden) ? gevonden[0] : gevonden)?.link ?? '';
      }

      if (!paginaUrl) throw new Error('Restaurant niet gevonden');

      // Scrape de detailpagina (met bekende coördinaten om geocoding te sparen)
      const detail = await fetchRestaurantDetail(paginaUrl, bekendeCoords, signal);
      if (signal?.aborted) return;

      setRestaurant({
        id: restaurantId,
        naam: detail.naam || bekend?.naam || '',
        slug: slug ?? '',
        adres: detail.adres || bekend?.adres || '',
        stad: detail.stad || bekend?.stad || '',
        land: bekend?.land || '',
        tekst: detail.tekst || '',
        sterren: detail.sterren ?? bekend?.sterren ?? 0,
        sterrenTekst: detail.sterrenTekst || bekend?.sterrenTekst || '',
        afbeeldingUrl: detail.afbeeldingUrl || bekend?.afbeeldingUrl || '',
        paginaUrl,
        // Categorieen en dieten bestaan alleen in de filters van de site, niet
        // op de recensiepagina zelf; die komen dus uit de al geladen lijst.
        categorieen: bekend?.categorieen ?? [],
        dieten: bekend?.dieten ?? [],
        latitude: detail.latitude || bekend?.latitude || null,
        longitude: detail.longitude || bekend?.longitude || null,
        datum: bekend?.datum ?? null,
      });
    } catch (e) {
      // Afgebroken omdat het scherm sloot is geen fout.
      if (signal?.aborted) return;
      // Staat er al iets op het scherm uit de geladen lijst, dan is een
      // mislukte ververs geen reden om een foutmelding te tonen.
      if (!bekend) setError(e instanceof Error ? e.message : 'Kon restaurant niet laden');
    } finally {
      setIsLoading(false);
    }
  }

  // Alleen opnieuw als de naam echt verandert.
  const schermOpties = useMemo(
    // Balk uit. Vanaf de tweede recensie gaf die geen aanrakingen meer door:
    // de terugknop en het veeggebaar deden niets, terwijl dezelfde navigatie
    // vanuit de pagina zelf wél werkte. Een eigen knop op de foto doet
    // hetzelfde en is niet afhankelijk van dat gedrag.
    () => ({ headerShown: false }),
    []
  );

  const openMaps = () => {
    // Zoek op naam + adres zodat Google Maps de echte zaak-vermelding toont
    // (met openingstijden/reviews); val terug op kale coördinaten.
    // NB: geen query_place_id — dat veld verwacht een Google Place-ID, geen naam.
    if (restaurant?.adres) {
      const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${restaurant.naam}, ${restaurant.adres}`)}`;
      openLink(url, 'detail:maps-adres');
    } else if (restaurant?.latitude && restaurant?.longitude) {
      const url = `https://www.google.com/maps/search/?api=1&query=${restaurant.latitude},${restaurant.longitude}`;
      openLink(url, 'detail:maps-coords');
    }
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>Restaurant laden...</Text>
      </View>
    );
  }

  if (error || !restaurant) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorEmoji}>😕</Text>
        <Text style={styles.errorText}>{error || 'Restaurant niet gevonden'}</Text>
      </View>
    );
  }

  return (
    <>
      {/* Vastgehouden: anders zet elke hertekening opnieuw de schermopties,
          en daar kan de navigatiestapel op vastlopen. */}
      <Stack.Screen options={schermOpties} />
      <ScrollView style={styles.container} bounces={false}>
        {/* Hero afbeelding met favoriet/geweest-knoppen */}
        <View>
          {restaurant.afbeeldingUrl ? (
            <Image
              source={{ uri: restaurant.afbeeldingUrl }}
              style={styles.heroImage}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.heroPlaceholder}>
              <Text style={styles.heroEmoji}>🍟</Text>
            </View>
          )}
          {/* Terug, op de foto. Vervangt de balk bovenin, die vanaf de tweede
              recensie geen aanrakingen meer doorgaf. */}
          <TouchableOpacity
            style={[styles.floatBtn, styles.terugBtn, { top: insets.top + Spacing.sm }]}
            onPress={() => {
              // Gemeten, niet aangenomen: een hang van vier seconden voelt
              // precies als een knop die niet reageert, en we weten nog niet
              // welke van de twee het is.
              const begonnen = Date.now();
              spoor('terugknop ingedrukt');
              router.back();
              meetTraag('router.back()', begonnen, 150);
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Terug"
          >
            <Ionicons name="chevron-back" size={24} color={Colors.textOnPrimary} />
          </TouchableOpacity>

          <View style={[styles.floatActions, { top: insets.top + Spacing.sm }]}>
            <TouchableOpacity
              style={styles.floatBtn}
              onPress={() => toggleVisited(restaurantId)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <Ionicons
                name={bezocht ? 'checkmark-circle' : 'checkmark-circle-outline'}
                size={24}
                color={bezocht ? Colors.success : '#FFFFFF'}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.floatBtn}
              onPress={() => toggleFavorite(restaurantId)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <Ionicons
                name={favoriet ? 'heart' : 'heart-outline'}
                size={24}
                color={favoriet ? Colors.error : '#FFFFFF'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Content */}
        <View style={styles.content}>

          {/* Naam en beoordeling */}
          <Text style={styles.naam}>{restaurant.naam}</Text>
          <View style={styles.ratingRow}>
            <StarRating rating={restaurant.sterren} size="lg" />
          </View>

          {/* Categorieën en dieet */}
          {(restaurant.categorieen.length > 0 || (restaurant.dieten?.length ?? 0) > 0) && (
            <View style={styles.categories}>
              {restaurant.categorieen.map(cat => (
                <View key={cat} style={styles.categoryChip}>
                  <Text style={styles.categoryText}>{cat}</Text>
                </View>
              ))}
              {(restaurant.dieten ?? []).map(dieet => (
                <View key={dieet} style={[styles.categoryChip, styles.dieetChip]}>
                  <Ionicons name="leaf" size={12} color={Colors.textOnPrimary} />
                  <Text style={[styles.categoryText, styles.dieetText]}>{dieet}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Adres */}
          {restaurant.adres ? (
            <TouchableOpacity onPress={openMaps} activeOpacity={0.7}>
              <View style={styles.infoCard}>
                <Text style={styles.infoLabel}>Adres</Text>
                <Text style={styles.infoValue}>{restaurant.adres}</Text>
                <Text style={styles.infoAction}>Open in Google Maps →</Text>
              </View>
            </TouchableOpacity>
          ) : null}

          {/* Mini-kaart.
              Tijdelijk uit: dit is een tweede kaart naast die op het
              kaarttabblad, en het afbreken ervan bij het terugnavigeren is de
              verdachte voor de app die vastloopt op de terugknop. Eén regel
              terugzetten zodra we het zeker weten. */}
          {TOON_MINIKAART && restaurant.latitude && restaurant.longitude && (
            <TouchableOpacity onPress={openMaps} activeOpacity={0.9}>
              <View style={styles.miniMapContainer}>
                <MapView
                  provider={PROVIDER_GOOGLE}
                  style={styles.miniMap}
                  initialRegion={{
                    latitude: restaurant.latitude,
                    longitude: restaurant.longitude,
                    latitudeDelta: 0.01,
                    longitudeDelta: 0.01,
                  }}
                  scrollEnabled={false}
                  zoomEnabled={false}
                  rotateEnabled={false}
                  pitchEnabled={false}
                >
                  <Marker
                    coordinate={{
                      latitude: restaurant.latitude,
                      longitude: restaurant.longitude,
                    }}
                    pinColor={Colors.mapMarker}
                  />
                </MapView>
              </View>
            </TouchableOpacity>
          )}

          {/* Recensie */}
          {restaurant.tekst ? (
            <View style={styles.reviewSection}>
              <Text style={styles.sectionTitle}>Recensie</Text>
              <Text style={styles.reviewText}>{restaurant.tekst}</Text>
            </View>
          ) : null}

          {/* Knoppen */}
          {(restaurant.adres || restaurant.latitude) && (
            <View style={styles.actions}>
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={openMaps}
                activeOpacity={0.8}
              >
                <Text style={styles.primaryButtonText}>
                  Navigeer erheen
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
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
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    gap: Spacing.md,
    padding: Spacing.xl,
  },
  errorEmoji: {
    fontSize: 48,
  },
  errorText: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  heroImage: {
    width: SCREEN_WIDTH,
    height: 250,
  },
  heroPlaceholder: {
    width: SCREEN_WIDTH,
    height: 200,
    backgroundColor: Colors.categoryBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroEmoji: {
    fontSize: 64,
  },
  terugBtn: {
    position: 'absolute',
    left: Spacing.md,
  },
  content: {
    padding: Spacing.xl,
    gap: Spacing.lg,
  },
  naam: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.text,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  dieetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2E7D32',
  },
  dieetText: {
    color: Colors.textOnPrimary,
  },
  categoryChip: {
    backgroundColor: Colors.categoryBg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  categoryText: {
    fontSize: FontSize.sm,
    color: Colors.categoryText,
    fontWeight: '600',
  },
  infoCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.lg,
    ...Shadow.sm,
  },
  infoLabel: {
    fontSize: FontSize.xs,
    color: Colors.textLight,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  infoValue: {
    fontSize: FontSize.md,
    color: Colors.text,
    lineHeight: 22,
  },
  infoAction: {
    fontSize: FontSize.sm,
    color: Colors.primary,
    fontWeight: '600',
    marginTop: Spacing.sm,
  },
  miniMapContainer: {
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    ...Shadow.md,
  },
  miniMap: {
    width: '100%',
    height: 160,
  },
  reviewSection: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.text,
  },
  reviewText: {
    fontSize: FontSize.md,
    color: Colors.text,
    lineHeight: 24,
  },
  floatActions: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  floatBtn: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    gap: Spacing.md,
    marginTop: Spacing.lg,
    marginBottom: Spacing.xxl,
  },
  primaryButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.lg,
    alignItems: 'center',
    ...Shadow.md,
  },
  primaryButtonText: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textOnPrimary,
  },
  secondaryButton: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.lg,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  secondaryButtonText: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.primary,
  },
});
