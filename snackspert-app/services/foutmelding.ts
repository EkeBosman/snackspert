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

/**
 * Hoe lang een mislukt verzoek mag duren voordat het geen verbindingsprobleem
 * meer is.
 *
 * Een toestel zonder bereik faalt vrijwel meteen: de naam wordt niet opgelost
 * of de verbinding komt niet tot stand. Blijft een verzoek eerst tientallen
 * seconden hangen en sneuvelt het dan, dan is er wél verbinding en ligt het
 * aan de andere kant. Dat is precies hoe we erachter kwamen dat de
 * overzichtspagina met te veel resultaten tegelijk omviel — een melding die
 * met alleen een tekstfilter was weggegooid.
 */
const TRAAG_MS = 5000;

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

      // Hebben we hem zelf gestuurd, dan is er bij meldFout() al gewogen of
      // hij de moeite waard is. Niet nog een keer wegfilteren.
      if (event.tags?.waar) return event;

      // Fouten die Sentry zelf oppikt gaan wel langs de zeef.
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

  // Geef je duurMs mee, dan telt die zwaarder dan de tekst: een verzoek dat
  // eerst lang bleef hangen wordt altijd gemeld, ook als het "Network request
  // failed" heet.
  const duur = typeof extra?.duurMs === 'number' ? extra.duurMs : null;
  const traag = duur !== null && duur >= TRAAG_MS;

  if (!traag && isVerbindingsruis(`${fouting.name}: ${fouting.message}`)) return;

  Sentry.captureException(fouting, { tags: { waar }, extra });
}

/**
 * Laat een spoor achter in het kruimelspoor van Sentry.
 *
 * Bedoeld voor momenten waarvan we achteraf willen weten of ze gebeurd zijn en
 * hoe lang ze duurden — niet voor fouten. Ze reizen mee met de volgende
 * melding en verschijnen onder "Breadcrumbs".
 *
 * Reden van bestaan: de klacht "de terugknop doet niets vanaf de tweede zaak"
 * is vier keer op gevoel verklaard en vier keer mis. Zonder meten blijft het
 * gissen, en een hang van vier seconden ziet er voor een gebruiker precies zo
 * uit als een knop die niet reageert.
 */
export function spoor(wat: string, data?: Record<string, unknown>): void {
  if (!FOUTMELDING_AAN) return;
  try {
    Sentry.addBreadcrumb({
      category: 'snackspert',
      message: wat,
      level: 'info',
      data,
    });
  } catch {
    // Een kruimelspoor mag nooit de reden zijn dat er iets stukgaat.
  }
}

/**
 * Meet hoe lang iets duurt en legt dat vast als het de moeite waard is.
 *
 * Alles onder de drempel blijft ongemeld: anders verdrinkt het spoor in
 * metingen van één milliseconde.
 */
export function meetTraag(wat: string, begonnenOp: number, drempelMs = 250): void {
  const duur = Date.now() - begonnenOp;
  if (duur < drempelMs) return;
  spoor(`traag: ${wat}`, { duurMs: duur });
}
