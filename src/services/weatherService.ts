// src/services/weatherService.ts
import * as Sentry from "@sentry/react";
import { getWeatherData, getAirQualityData } from './weatherApi';
import { reverseGeocode, type GeocodeResult } from './geocodingService';
import type { Language } from '../translations';
import type { WeatherUnit } from '../utils/formatters';
import type { AirQualityData, WeatherData } from '../types/weather';
import { SENTRY_TAGS } from '../constants/errorConstants';
import { shortCoordsText } from '../utils/placeLink';

// Definim la interfície de resposta
export interface FetchResult {
  weatherRaw: WeatherData;
  geoData: GeocodeResult;
  // La qualitat de l'aire, encara en curs: la previsió no l'espera (vegeu fetchAllWeatherData). No falla mai: dona null
  // si l'API de qualitat de l'aire falla, que és un servidor a part i un giny secundari.
  aqiPromise: Promise<AirQualityData | null>;
}

/**
 * Servei d'Orquestració de Dades Meteorològiques.
 * Centralitza la lògica de demanar dades a Open-Meteo, Qualitat de l'Aire i Geocoding en paral·lel. Torna quan hi ha la
 * previsió i el nom; la qualitat de l'aire, com a promesa a part.
 */
export const fetchAllWeatherData = async (
  lat: number, 
  lon: number, 
  unit: WeatherUnit,
  lang: Language,
  locationName?: string,
  country?: string
): Promise<FetchResult> => {
  
  try {
      // 1. Iniciem les peticions en paral·lel per màxima velocitat (Non-blocking)
      const weatherPromise = getWeatherData(lat, lon, unit);
      // La qualitat de l'aire ve d'un altre servidor d'Open-Meteo (air-quality-api): si falla, abans feia caure tot el
      // Promise.all i l'usuari es quedava sense previsió per un giny secundari. Ara es mostra la previsió sense aquest
      // giny (que ja sap pintar "sense dades"). L'error ja el reporta fetchWithRetry a Sentry.
      // Tampoc no s'espera: amb el servidor lent, els reintents (3 i 8 s) feien esperar el tauler fins a ~40 s quan la
      // previsió ja havia arribat. Va a part i WeatherRepository la fa servir si ja hi és o la passa després.
      const aqiPromise: Promise<AirQualityData | null> = getAirQualityData(lat, lon).catch(() => null);
      
      // 2. Lògica condicional per al nom de la ubicació
      // Si és "La Meva Ubicació" (GPS), fem geocoding invers. Si no, usem el text proporcionat.
      const namePromise: Promise<GeocodeResult> = (locationName === "La Meva Ubicació" || !locationName) 
        ? reverseGeocode(lat, lon, lang).then((place): GeocodeResult => (
            // Un punt del mar triat al mapa o amb un enllaç sense nom: les coordenades, i el mar en lloc del país (com
            // mapPlaceName.seaPointPlace). Amb el GPS no: el títol va al missatge de compartir, i ha de ser el nom del mar.
            place.atSea && !locationName ? { city: shortCoordsText(lat, lon), country: place.city } : place))
        : Promise.resolve({ city: locationName || "Ubicació actual", country: country || "Local" });

      // 3. Esperem la previsió i el nom (la qualitat de l'aire continua pel seu compte)
      const [weatherRaw, geoData] = await Promise.all([
        weatherPromise,
        namePromise
      ]);

      return { weatherRaw, geoData, aqiPromise };

  } catch (error) {
      // 4. Captura d'errors centralitzada al servei
      Sentry.captureException(error, {
        tags: { 
            service: SENTRY_TAGS.SERVICE_WEATHER_API,
            action: 'fetchAllWeatherData'
        },
        extra: { lat, lon, unit, lang }
      });
      
      // Re-llancem l'error perquè el Repositori el gestioni i notifiqui a la UI
      throw error;
  }
};