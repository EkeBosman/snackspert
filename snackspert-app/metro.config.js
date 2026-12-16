// Metro-configuratie met de Sentry-aanvulling.
//
// Waarom dit bestand bestaat: zonder dit krijgen de bundel en de bijbehorende
// source map geen gedeelde Debug ID. Sentry kan een stacktrace dan niet
// terugvertalen naar leesbare regels, en blijft hangen op "<unknown>" — wat
// precies het probleem was bij de crash van 16 december.
//
// getSentryExpoConfig is de vervanger van getDefaultConfig; verder is er
// niets aangepast aan de standaardinstellingen van Expo.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
