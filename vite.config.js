// vite.config.js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Biblioteques GPL-2.0 que van dins de la web publicada (la temperatura en superfície del radar). La GPL demana que la
// còpia distribuïda porti el text de la llicència i digui on és el codi font: third-party-licenses.txt es genera a
// cada compilació, amb les versions instal·lades (Dependabot les pot canviar).
const GPL_PACKAGES = [
  { name: '@openmeteo/weather-map-layer', source: 'https://github.com/open-meteo/weather-map-layer' },
  { name: '@openmeteo/file-reader', source: 'https://github.com/open-meteo/typescript-omfiles' }
];

function thirdPartyLicenses() {
  const nodeModules = (path) => fileURLToPath(new URL(`./node_modules/${path}`, import.meta.url));
  return {
    name: 'meteoai-third-party-licenses',
    apply: 'build',
    generateBundle() {
      const packages = GPL_PACKAGES.map(({ name, source }) => {
        const { version } = JSON.parse(readFileSync(nodeModules(`${name}/package.json`), 'utf8'));
        return `- ${name} ${version}, d'Open-Meteo. Codi font / source code: ${source}`;
      });
      const gpl = readFileSync(nodeModules('@openmeteo/weather-map-layer/LICENSE'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'third-party-licenses.txt',
        // Amb la marca UTF-8 (BOM) al davant, el navegador llegeix bé els accents encara que el servidor no digui la
        // codificació.
        source: '﻿' + [
          'MeteoToni AI — llicències de tercers / third-party licenses',
          '',
          'El codi de MeteoToni AI és MIT: https://github.com/tonitapias/meteoai',
          "La capa de temperatura en superfície del radar fa servir aquestes biblioteques, sota la GNU GPL 2.0:",
          'The radar surface temperature layer uses these libraries, under the GNU GPL v2.0:',
          '',
          ...packages,
          '',
          '-'.repeat(78),
          '',
          gpl
        ].join('\n')
      });
    }
  };
}

// meteotoniai.com, a l'arrel. Mentre duri la mudança, deploy.yml també construeix l'adreça antiga
// (tonitapias.github.io/meteoai) amb BASE_PATH=/meteoai/.
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  
  build: {
    sourcemap: true, //[cite: 3]
    chunkSizeWarningLimit: 2000, // Ajustat a 2MB per silenciar l'avís del motor GIS WebGL
    rollupOptions: {
      output: {
        manualChunks: {
          // Separem les llibreries grans per optimitzar la càrrega i la persistència a la memòria cau
          'vendor-react': ['react', 'react-dom'], //[cite: 3]
          'vendor-utils': ['lucide-react', 'zod'], //[cite: 3]
          'vendor-mapbox': ['mapbox-gl'] // NOU: Aïllament estratègic de la llibreria WebGL
          // La temperatura en superfície (@openmeteo/weather-map-layer) NO va aquí: un bloc manual s'enduria l'ajudant
          // de precàrrega de Vite i el bloc principal l'importaria d'entrada. Té el seu bloc per l'import dinàmic de
          // hooks/radar/openMeteoLayerLib.ts.
        }
      }
    }
  },

  // La capa de temperatura en superfície (@openmeteo/weather-map-layer) troba el seu worker i el lector WebAssembly
  // amb new URL(..., import.meta.url): si Vite la pre-empaqueta en desenvolupament, aquests camins es trenquen.
  optimizeDeps: {
    exclude: ['@openmeteo/weather-map-layer']
  },

  plugins: [
    react(), //[cite: 3]
    thirdPartyLicenses(),
    VitePWA({
      // 'prompt' (no 'autoUpdate') + workbox.skipWaiting/clientsClaim a false:
      // un SW nou NO pren el control sol — es queda "waiting" fins que
      // AutoUpdate.tsx crida updateServiceWorker() en un moment en què la
      // recàrrega no molesta (utils/autoUpdatePolicy.ts). Sense els dos flags de
      // workbox, la GENERATED SW crida self.skipWaiting() igualment encara
      // que registerType sigui 'prompt' (registerType només controla el
      // client, no el SW generat), i el nou SW pren el control mentre la
      // pestanya ja oberta segueix executant el JS antic en memòria — que és
      // precisament el que feia penjar l'app en desplegar.
      registerType: 'prompt',
      workbox: {
        skipWaiting: false,
        clientsClaim: false,
        // Per defecte només js/css/html: s'hi afegeixen les lletres del titular de benvinguda (uns 25 KB) perquè
        // sense connexió la pantalla d'inici es vegi igual.
        globPatterns: ['**/*.{js,css,html}', '**/fraunces-titular-*.woff2', '**/satisfy-titular-*.woff2'],
        // La biblioteca de la temperatura en superfície i els seus workers (uns 225 KB) només els baixa qui activa la
        // capa, i sense connexió no serveixen de res. El WebAssembly (.wasm) ja queda fora de globPatterns.
        globIgnores: [
          '**/node_modules/**/*',
          '**/openMeteoLayerLib-*.js',
          '**/worker-*.js',
          '**/om_file_format.web-*.js',
          '**/leaflet-pbf-worker-*.js'
        ],
        // El service worker respon totes les navegacions amb l'app (index.html): l'avís de llicències, que s'enllaça
        // des del README, s'ha d'obrir com a text.
        navigateFallbackDenylist: [/\/third-party-licenses\.txt$/]
      },
      devOptions: {
        enabled: true //[cite: 3]
      },
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'favicon-96x96.png', 'maskable-icon.png'], //[cite: 3]
      manifest: {
        name: 'MeteoToni AI', //[cite: 3]
        short_name: 'MeteoToni', //[cite: 3]
        description: "Previsió del temps amb quatre models mundials, el model nacional de més detall on n'hi ha i un resum fet per IA.", //[cite: 3]
        lang: 'ca',
        theme_color: '#05060A', //[cite: 3]
        background_color: '#05060A', //[cite: 3]
        display: 'standalone', //[cite: 3]
        orientation: 'any', //[cite: 3]
        scope: base,
        start_url: base,
        icons: [
          {
            src: 'android-chrome-192x192.png', //[cite: 3]
            sizes: '192x192', //[cite: 3]
            type: 'image/png' //[cite: 3]
          },
          {
            src: 'android-chrome-512x512.png', //[cite: 3]
            sizes: '512x512', //[cite: 3]
            type: 'image/png' //[cite: 3]
          },
          {
             src: 'maskable-icon.png', //[cite: 3]
             sizes: '512x512', //[cite: 3]
             type: 'image/png', //[cite: 3]
             purpose: 'maskable' //[cite: 3]
          }
        ],
        screenshots: [
          {
            src: 'screenshot-mobile.png', //[cite: 3]
            sizes: '600x1298', //[cite: 3]
            type: 'image/png', //[cite: 3]
            form_factor: 'narrow', //[cite: 3]
            label: "El temps d'ara" //[cite: 3]
          },
          {
            src: 'screenshot-desktop.png', //[cite: 3]
            sizes: '1440x780', //[cite: 3]
            type: 'image/png', //[cite: 3]
            form_factor: 'wide', //[cite: 3]
            label: "Pantalla d'inici" //[cite: 3]
          }
        ]
      }
    })
  ],

  test: {
    globals: true, //[cite: 3]
    environment: 'jsdom', //[cite: 3]
    setupFiles: './src/test/setup.ts', //[cite: 3]
  }
});