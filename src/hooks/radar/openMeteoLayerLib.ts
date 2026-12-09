// src/hooks/radar/openMeteoLayerLib.ts
// Punt d'entrada de la biblioteca d'Open-Meteo per a la temperatura en superfície: useSurfaceTemperature.ts la
// carrega amb import() només quan s'activa la capa. Té fitxer propi perquè el bloc que en surt es digui
// openMeteoLayerLib-*.js i el service worker no el desi per a tothom (globIgnores de vite.config.js).
export * from '@openmeteo/weather-map-layer';
