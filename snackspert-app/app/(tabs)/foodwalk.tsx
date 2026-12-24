import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  SectionList,
} from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { router } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Restaurant } from '../../types';
import { useRestaurants } from '../../hooks/useRestaurants';
import { useUserLocation } from '../../hooks/useUserLocation';
import { Colors, FontSize, Spacing } from '../../constants/theme';
import { maakFoodwalk, Foodwalk, heeftPlek, STRAAL_KM, kaartGebied, Vak } from '../../utils/foodwalk';
import { afstandKm } from '../../utils/afstand';

/**
 * Hoeveel eigen zaken een stad minstens moet hebben.
 *
 * Drie, want zoveel haltes telt de kortste wandeling. Stond eerst op acht, uit
 * de tijd dat een wandeling er vijf moest hebben — en daardoor ontbraken
 * Groningen, Nijmegen, Breda en Den Bosch, die het allemaal prima aankunnen.
 *
 * Het aantal alleen is niet genoeg: drie zaken aan drie kanten van de stad
 * leveren nog steeds niets op. Daarom wordt er per stad ook echt een
 * wandeling geprobeerd.
 */
const MINIMUM_PER_STAD = 3;

interface Startpunt {
  naam: string;
  latitude: number;
  longitude: number;
  /**
   * Bij een stad: alle zaken daar, zodat de wandeling overal in die stad kan
   * beginnen. Bij "hier in de buurt" leeg — dan telt juist de afstand tot jou.
   */
  zaken?: Restaurant[];
}

export default function FoodwalkScherm() {
  const { restaurants, isLoading } = useRestaurants();
  const { request: vraagLocatie } = useUserLocation();

  // De kaart alleen opbouwen zolang dit tabblad in beeld is. Tabbladen blijven
  // anders in het geheugen staan zodra je ze een keer hebt geopend, en dan
  // staan er twee Google-kaarten tegelijk open. Dat is precies het soort
  // stapeling waar de hang-meldingen op wezen.
  const inBeeld = useIsFocused();

  const [start, setStart] = useState<Startpunt | null>(null);
  const [walk, setWalk] = useState<Foodwalk | null>(null);
  const [geenRoute, setGeenRoute] = useState(false);
  const [bezig, setBezig] = useState(false);
  const [stadMenuOpen, setStadMenuOpen] = useState(false);

  const kaartRef = useRef<MapView | null>(null);
  const paginaRef = useRef<ScrollView | null>(null);
  // Terwijl een vinger op de kaart ligt mag de pagina niet meescrollen; anders
  // vecht het verslepen van de kaart met het scrollen van het scherm.
  const [paginaScrollt, setPaginaScrollt] = useState(true);

  /** Hoeveel zaken de wandeling telt. Vijf is een mooie middag, drie een ommetje. */
  const [aantal, setAantal] = useState(5);

  /**
   * De gemeten maat van het kaartvak.
   *
   * Die is nodig om het beeld uit te rekenen: de verhouding van het vak bepaalt
   * hoeveel graden breedte en lengte erin passen. Tot de eerste meting nemen we
   * een gangbare telefoon aan, zodat het eerste beeld ook al klopt.
   */
  const [vak, setVak] = useState<Vak>({ breedte: 361, hoogte: 220 });

  /**
   * Steden met genoeg zaken om te wandelen, met een startpunt in het midden.
   *
   * Het midden is de mediaan en niet het gemiddelde. Een gemiddelde wordt
   * meegesleurd door één zaak met een verkeerde coördinaat — en die zitten er
   * echt tussen, zoals een Amsterdamse zaak die bij Maastricht staat
   * ingetekend. In een stad met acht zaken verschuift zo'n fout het middelpunt
   * een achtste van de afstand; de mediaan merkt er niets van.
   */
  const steden = useMemo(() => {
    const perStad = new Map<
      string,
      { lats: number[]; lngs: number[]; landen: string[]; zaken: Restaurant[] }
    >();
    for (const r of restaurants) {
      if (!heeftPlek(r) || !r.stad) continue;
      const huidig = perStad.get(r.stad) ?? { lats: [], lngs: [], landen: [], zaken: [] };
      huidig.lats.push(r.latitude);
      huidig.lngs.push(r.longitude);
      huidig.zaken.push(r);
      if (r.land) huidig.landen.push(r.land);
      perStad.set(r.stad, huidig);
    }
    return [...perStad.entries()]
      .filter(([, v]) => v.lats.length >= MINIMUM_PER_STAD)
      .map(([naam, v]) => ({
        naam,
        aantal: v.lats.length,
        land: meestVoorkomend(v.landen) || 'Nederland',
        latitude: mediaan(v.lats),
        longitude: mediaan(v.lngs),
        zaken: v.zaken,
      }))
      // Alleen steden waar het ook echt lukt. Een vast toeval, zodat het menu
      // er bij elke tekenbeurt hetzelfde uitziet.
      .filter(stad =>
        maakFoodwalk({
          zaken: restaurants,
          start: { latitude: stad.latitude, longitude: stad.longitude },
          beginUit: stad.zaken,
          aantal: MINIMUM_PER_STAD,
          // Vast maar wél wisselend: elke poging moet een ander beginpunt
          // kunnen pakken, terwijl het menu er bij elke tekenbeurt hetzelfde
          // uitziet.
          toeval: vasteReeks(),
        }) !== null
      )
      .sort((a, b) => b.aantal - a.aantal);
  }, [restaurants]);

  /**
   * De steden gegroepeerd per land, Nederland bovenaan.
   *
   * Drieëndertig steden achter elkaar is een lange lijst om doorheen te
   * zoeken, en bijna iedereen die hem opent zoekt een Nederlandse stad.
   */
  const perLand = useMemo(() => {
    const groepen = new Map<string, typeof steden>();
    for (const stad of steden) {
      const rij = groepen.get(stad.land) ?? [];
      rij.push(stad);
      groepen.set(stad.land, rij);
    }
    return [...groepen.entries()]
      .map(([land, data]) => ({
        title: land,
        data,
        totaal: data.reduce((t, s) => t + s.aantal, 0),
      }))
      .sort((a, b) => {
        if (a.title === 'Nederland') return -1;
        if (b.title === 'Nederland') return 1;
        return b.totaal - a.totaal;
      });
  }, [steden]);

  /**
   * Zet het beeld zo dat de hele route erin past.
   *
   * Eerst rekende ik dat zelf uit met een hoogte en een breedte, maar het
   * kaartje is breder dan hoog en een graad lengte is op deze breedtegraad
   * maar 62% van een graad breedte. Bij een route die vooral noord-zuid loopt
   * sneed dat de boven- en onderkant eraf: dan stonden er van de vijf haltes
   * nog twee in beeld, met de lijn het kaartje uit.
   *
   * fitToCoordinates rekent dat allemaal zelf uit, inclusief de verhouding van
   * het vak waarin de kaart staat.
   */
  const pasBeeldAan = useCallback(
    (route: Foodwalk | null, maat: Vak) => {
      if (!route) return;
      const gebied = kaartGebied(
        route.haltes.map(h => ({
          latitude: h.zaak.latitude,
          longitude: h.zaak.longitude,
        })),
        maat
      );
      kaartRef.current?.animateToRegion(gebied, 500);
    },
    []
  );

  useEffect(() => {
    pasBeeldAan(walk, vak);
  }, [walk, vak, pasBeeldAan]);

  const genereer = useCallback(
    // Het aantal gaat uitdrukkelijk mee, zodat een tik op 3 meteen een route
    // van drie geeft en niet pas bij het volgende rondje.
    (vanaf: Startpunt, hoeveel: number = aantal) => {
      const nieuw = maakFoodwalk({
        zaken: restaurants,
        start: vanaf,
        beginUit: vanaf.zaken,
        aantal: hoeveel,
      });
      setWalk(nieuw);
      setGeenRoute(nieuw === null);
    },
    [restaurants, aantal]
  );

  const vanafMijnLocatie = useCallback(async () => {
    setBezig(true);
    try {
      const c = await vraagLocatie();
      if (!c) {
        // Geen toestemming of geen signaal. Dan is een stad kiezen de uitweg,
        // en dat zegt het scherm hieronder ook.
        setStart(null);
        setGeenRoute(true);
        setWalk(null);
        return;
      }
      const punt = { naam: 'Jouw locatie', ...c };
      setStart(punt);
      genereer(punt);
    } finally {
      setBezig(false);
    }
  }, [vraagLocatie, genereer]);

  const kiesStad = useCallback(
    (stad: Startpunt) => {
      setStadMenuOpen(false);
      setStart(stad);
      genereer(stad);
    },
    [genereer]
  );

  if (isLoading && restaurants.length === 0) {
    return (
      <View style={styles.midden}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.scherm}>
      <ScrollView
        ref={paginaRef}
        contentContainerStyle={styles.inhoud}
        scrollEnabled={paginaScrollt}
      >
        {!walk && (
          <View style={styles.uitleg}>
            <Ionicons name="walk" size={40} color={Colors.primary} />
            <Text style={styles.uitlegTitel}>Maak er een rondje van</Text>
            <Text style={styles.uitlegTekst}>
              Een paar zaken op loopafstand, in één route. Verschillende keukens, zodat
              je niet drie keer achter elkaar hetzelfde eet.
            </Text>
          </View>
        )}

        <View style={styles.knoppen}>
          <TouchableOpacity
            style={styles.knopPrimair}
            onPress={vanafMijnLocatie}
            disabled={bezig}
            activeOpacity={0.8}
          >
            {bezig ? (
              <ActivityIndicator color={Colors.textOnPrimary} />
            ) : (
              <>
                <Ionicons name="locate" size={18} color={Colors.textOnPrimary} />
                <Text style={styles.knopPrimairTekst}>Hier in de buurt</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.knopTweede}
            onPress={() => setStadMenuOpen(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="business" size={18} color={Colors.primary} />
            <Text style={styles.knopTweedeTekst}>Kies een stad</Text>
          </TouchableOpacity>
        </View>

        {geenRoute && (
          <View style={styles.leeg}>
            <Text style={styles.leegTitel}>Hier valt niet te wandelen</Text>
            <Text style={styles.leegTekst}>
              Binnen {STRAAL_KM.toString().replace('.', ',')} km liggen te weinig zaken bij
              elkaar. Kies een stad — daar lukt het bijna altijd.
            </Text>
          </View>
        )}

        {walk && start && (
          <>
            <View style={styles.samenvatting}>
              <Text style={styles.samenvattingTitel}>
                {walk.haltes.length} zaken vanaf {start.naam}
              </Text>
              {walk.haltes.length < aantal && (
                <Text style={styles.samenvattingLet}>
                  Meer dan {walk.haltes.length} op loopafstand lukt hier niet.
                </Text>
              )}
              <Text style={styles.samenvattingRegel}>
                {walk.totaalKm < 1
                  ? `${Math.round(walk.totaalKm * 1000)} meter`
                  : `${walk.totaalKm.toFixed(1).replace('.', ',')} km`}
                {' · ongeveer '}
                {walk.loopMinuten} min lopen
              </Text>
            </View>

            <View
              style={styles.kaartVak}
              onTouchStart={() => setPaginaScrollt(false)}
              onTouchEnd={() => setPaginaScrollt(true)}
              onTouchCancel={() => setPaginaScrollt(true)}
              onLayout={e => {
                const { width, height } = e.nativeEvent.layout;
                if (width > 0 && height > 0) setVak({ breedte: width, hoogte: height });
              }}
            >
              {inBeeld && (
              <MapView
                ref={kaartRef}
                provider={PROVIDER_GOOGLE}
                style={styles.kaart}
                initialRegion={gebiedVoor(walk)}
                // Bij de eerste route is de kaart nog niet klaar als het
                // effect hierboven loopt, dus passen we hem dan nogmaals aan.
                onMapReady={() => pasBeeldAan(walk, vak)}
              >
                <Polyline
                  coordinates={walk.haltes.map(h => ({
                    latitude: h.zaak.latitude,
                    longitude: h.zaak.longitude,
                  }))}
                  strokeColor={Colors.primary}
                  strokeWidth={4}
                />
                {walk.haltes.map((h, i) => (
                  <Marker
                    key={h.zaak.slug}
                    coordinate={{ latitude: h.zaak.latitude, longitude: h.zaak.longitude }}
                    tracksViewChanges={false}
                  >
                    <View style={styles.nummer}>
                      <Text style={styles.nummerTekst}>{i + 1}</Text>
                    </View>
                  </Marker>
                ))}
              </MapView>
              )}
            </View>

            <View style={styles.regel}>
              {/* Het wandelicoontje maakt duidelijk waar die cijfers over gaan;
                  naast elkaar is er geen ruimte voor het woord "zaken". */}
              <View style={styles.keuzeBalk}>
                <Ionicons name="walk" size={17} color={Colors.textLight} />
                {[3, 4, 5].map(n => {
                  const aan = n === aantal;
                  return (
                    <TouchableOpacity
                      key={n}
                      style={[styles.keuzeKnop, aan && styles.keuzeKnopAan]}
                      onPress={() => {
                        setAantal(n);
                        if (start) genereer(start, n);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.keuzeTekst, aan && styles.keuzeTekstAan]}>{n}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={styles.knopOpnieuw}
                onPress={() => genereer(start)}
                activeOpacity={0.8}
              >
                <Ionicons name="shuffle" size={18} color={Colors.primary} />
                <Text style={styles.knopOpnieuwTekst} numberOfLines={1}>
                  Nog een rondje
                </Text>
              </TouchableOpacity>
            </View>

            {walk.haltes.map((h, i) => (
              <TouchableOpacity
                key={h.zaak.slug}
                style={styles.halte}
                activeOpacity={0.7}
                onPress={() =>
                  router.push({ pathname: '/restaurant/[id]', params: { id: h.zaak.slug } })
                }
              >
                <View style={styles.halteNummer}>
                  <Text style={styles.halteNummerTekst}>{i + 1}</Text>
                </View>
                <View style={styles.halteTekst}>
                  <Text style={styles.halteNaam} numberOfLines={1}>
                    {h.zaak.naam}
                  </Text>
                  <Text style={styles.halteOnder} numberOfLines={1}>
                    {h.zaak.categorieen.join(' · ') || 'Snackbar'}
                    {i > 0 && ` · ${Math.round(h.vanafVorigeKm * 1000)} m lopen`}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textLight} />
              </TouchableOpacity>
            ))}

          </>
        )}
      </ScrollView>

      <Modal
        visible={stadMenuOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setStadMenuOpen(false)}
      >
        <View style={styles.modalAchter}>
          <View style={styles.modalVak}>
            <View style={styles.modalKop}>
              <Text style={styles.modalTitel}>Kies een stad</Text>
              <TouchableOpacity onPress={() => setStadMenuOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={24} color={Colors.text} />
              </TouchableOpacity>
            </View>
            <SectionList
              sections={perLand}
              keyExtractor={s => s.naam}
              stickySectionHeadersEnabled={false}
              renderSectionHeader={({ section }) => (
                <Text style={styles.landKop}>{section.title}</Text>
              )}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.stadRegel}
                  onPress={() => kiesStad(item)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.stadNaam}>{item.naam}</Text>
                  <Text style={styles.stadAantal}>{item.aantal}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Een voorspelbare reeks tussen 0 en 1, voor keuzes die stabiel moeten zijn. */
function vasteReeks(): () => number {
  let x = 123456789;
  return () => {
    x = (x * 48271) % 2147483647;
    return x / 2147483647;
  };
}

/** Het land dat het vaakst bij een stad hoort; losse uitschieters tellen niet. */
function meestVoorkomend(waarden: string[]): string | null {
  const telling = new Map<string, number>();
  for (const w of waarden) telling.set(w, (telling.get(w) ?? 0) + 1);
  let beste: string | null = null;
  let hoogste = 0;
  for (const [w, n] of telling) {
    if (n > hoogste) {
      hoogste = n;
      beste = w;
    }
  }
  return beste;
}

function mediaan(getallen: number[]): number {
  const op = [...getallen].sort((a, b) => a - b);
  const midden = Math.floor(op.length / 2);
  return op.length % 2 === 0 ? (op[midden - 1] + op[midden]) / 2 : op[midden];
}

/**
 * Een ruwe beginstand voor de kaart.
 *
 * Alleen om te voorkomen dat hij eerst de hele wereld laat zien; het nauwkeurig
 * passend maken doet pasBeeldAan zodra de kaart klaar is.
 */
function gebiedVoor(walk: Foodwalk) {
  const lats = walk.haltes.map(h => h.zaak.latitude);
  const lngs = walk.haltes.map(h => h.zaak.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.006, (maxLat - minLat) * 1.8),
    longitudeDelta: Math.max(0.006, (maxLng - minLng) * 1.8),
  };
}

const styles = StyleSheet.create({
  scherm: { flex: 1, backgroundColor: Colors.background },
  midden: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background },
  inhoud: { padding: Spacing.md, paddingBottom: Spacing.xl },

  uitleg: { alignItems: 'center', paddingVertical: Spacing.xl },
  uitlegTitel: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.text,
    marginTop: Spacing.sm,
  },
  uitlegTekst: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    lineHeight: 21,
  },

  knoppen: { flexDirection: 'row', gap: Spacing.sm },
  knopPrimair: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: 12,
  },
  knopPrimairTekst: { color: Colors.textOnPrimary, fontWeight: '700', fontSize: FontSize.md },
  knopTweede: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    borderRadius: 12,
  },
  knopTweedeTekst: { color: Colors.primary, fontWeight: '700', fontSize: FontSize.md },
  regel: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
    marginBottom: Spacing.md,
  },
  knopOpnieuw: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 12,
    borderRadius: 12,
  },
  knopOpnieuwTekst: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.primary,
    flexShrink: 1,
  },

  keuzeBalk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  keuzeKnop: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.categoryBg,
  },
  keuzeKnopAan: { backgroundColor: Colors.primary },
  keuzeTekst: { fontSize: FontSize.md, fontWeight: '700', color: Colors.categoryText },
  keuzeTekstAan: { color: Colors.textOnPrimary },

  leeg: { alignItems: 'center', paddingVertical: Spacing.xl },
  leegTitel: { fontSize: FontSize.lg, fontWeight: '700', color: Colors.text },
  leegTekst: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    lineHeight: 21,
  },

  samenvatting: { marginTop: Spacing.lg, marginBottom: Spacing.sm },
  samenvattingTitel: { fontSize: FontSize.lg, fontWeight: '700', color: Colors.text },
  samenvattingRegel: { fontSize: FontSize.sm, color: Colors.textSecondary, marginTop: 2 },
  samenvattingLet: { fontSize: FontSize.sm, color: Colors.categoryText, marginTop: 2 },

  kaartVak: {
    height: 220,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.md,
  },
  kaart: { flex: 1 },
  nummer: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.primary,
    borderWidth: 2,
    borderColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nummerTekst: { color: Colors.textOnPrimary, fontWeight: '700', fontSize: FontSize.xs },

  halte: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  halteNummer: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.categoryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halteNummerTekst: { color: Colors.categoryText, fontWeight: '700', fontSize: FontSize.sm },
  halteTekst: { flex: 1 },
  halteNaam: { fontSize: FontSize.md, fontWeight: '600', color: Colors.text },
  halteOnder: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },

  modalAchter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalVak: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '70%',
    paddingBottom: Spacing.lg,
  },
  modalKop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  modalTitel: { fontSize: FontSize.lg, fontWeight: '700', color: Colors.text },
  landKop: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textLight,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: 6,
  },
  stadRegel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  stadNaam: { fontSize: FontSize.md, color: Colors.text },
  stadAantal: { fontSize: FontSize.sm, color: Colors.textLight },
});
