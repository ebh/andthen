// Hermes, the store apps' JavaScript engine, has no Intl.Segmenter, and the passage and display-name
// rules count graphemes with it. The polyfill must load before expo-router/entry evaluates the routes.
import "@formatjs/intl-segmenter/polyfill.js";
import "expo-router/entry";
