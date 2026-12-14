import Constants from 'expo-constants';
import * as Sentry from '@sentry/react-native';
import { SENTRY_DSN } from '../constants/sentry';

/**
 * Foutmeldingen die bij Eke terechtkomen in plaats van bij niemand.
 *
 * Zonder dit hoor je een crash alleen als een gebruiker hem zelf meldt, en de
 * meeste mensen melden niets — ze verwijderen de app.
 *
 * De DSN staat in constants/sentry.ts. Is die leeg, dan doet dit bestand niets:
 * geen verbinding, geen vertraging, geen fout. Zo kan de app ook draaien zonder
 * dat er een Sentry-project achter hangt.
 *
 * app.json wordt nog als terugval gelezen, maar is niet de plek om hem te
 * zetten: dat veld zit in de vingerafdruk van de build, dus een wijziging daar
 * komt nooit via een update binnen. Zie constants/sentry.ts.
 */

const UIT_APP_JSON: string =
  (Constants.expoConfig?.extra as { sentryDsn?: string })?.sentryDsn || '';

const DSN: string = SENTRY_DSN || UIT_APP_JSON;

/**
 * Meldingen die niets over de app zeggen, alleen over de verbinding van de
 * gebruiker: geen bereik, een tunnel, wifi die wegvalt. Die horen niet in het
 * overzicht, want ze zijn met geen enkele code op te lossen en ze verdringen
 * de fouten waar je wél iets aan hebt.
 *
 * Let op het verschil: een antwoord mét een status (bijvoorbeeld "gaf 504") is
 * een serverfout en blijft gewoon gemeld — dat was precies hoe we die 504 op
 * de overzichtspagina gevonden hebben.
 */
const VERBINDINGSRUIS = [
  /network request failed/i,
  /the network connection was lost/i,
  /the request timed out/i,
  /timeout|timed out/i,
  /aborted|abort(error)?/i,
  /load failed/i,
  /connection (reset|refused|appears to be offline)/i,
  /internet connection appears to be offline/i,
];

function isVerbindingsruis(bericht: string): boolean {
  return VERBINDINGSRUIS.some((p) => p.test(bericht));
}

export const FOUTMELDING_AAN = DSN.length > 0;

let gestart = false;

/** Zet de foutmelding aan. Eén keer aanroepen, zo vroeg mogelijk. */
export function startFoutmelding(): void {
  if (!FOUTMELDING_AAN || gestart) return;
  gestart = true;

  Sentry.init({
    dsn: DSN,
    // Alleen fouten, geen prestatiemetingen: dat laatste stuurt voortdurend
    // gegevens en dat is hier nergens voor nodig.
    tracesSampleRate: 0,
    // In de simulator/ontwikkelserver niets versturen — dan is je overzicht
    // gevuld met je eigen gerommel in plaats van met echte gebruikers.
    enabled: !__DEV__,
    // Geen namen, e-mailadressen of IP-adressen meesturen. Dat scheelt een
    // categorie in de privacyvragenlijst van de App Store, en we hebben het
    // niet nodig om een fout te begrijpen.
    sendDefaultPii: false,
    // De app heeft geen accounts, maar laat ook geen toevallige
    // identificatiegegevens door.
    beforeSend(event) {
      delete event.user;
      delete event.server_name;

      // Ook fouten die Sentry zelf oppikt langs deze zeef halen, niet alleen
      // de meldingen die wij met meldFout() sturen.
      const bericht = [
        event.message,
        ...(event.exception?.values || []).map((v) => `${v.type}: ${v.value}`),
      ]
        .filter(Boolean)
        .join(' ');

      if (bericht && isVerbindingsruis(bericht)) return null;

      return event;
    },
  });
}

/**
 * Meld een fout waar de app zelf van herstelt.
 *
 * Gebruik dit alleen voor dingen die je wil weten. Een mislukte
 * netwerkaanvraag omdat iemand in de trein zit, is geen fout.
 */
export function meldFout(fout: unknown, waar: string, extra?: Record<string, unknown>): void {
  if (!FOUTMELDING_AAN) return;

  const fouting = fout instanceof Error ? fout : new Error(String(fout));
  if (isVerbindingsruis(`${fouting.name}: ${fouting.message}`)) return;

  Sentry.captureException(fouting, { tags: { waar }, extra });
}
