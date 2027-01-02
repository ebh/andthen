// Hermes, the store apps' JavaScript engine, has no Intl.Segmenter, and the passage and display-name
// rules count graphemes with it. The polyfill must load before expo-router/entry evaluates the routes.
import "@formatjs/intl-segmenter/polyfill.js";
import "./client/services/errorReportingAtStart";
// The native menu adapter makes every Tamagui `Menu` the platform's own menu in the store apps.
import "@tamagui/native/setup-expo-ui-menu";
import "expo-router/entry";
