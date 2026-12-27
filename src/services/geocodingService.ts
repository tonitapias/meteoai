// src/services/geocodingService.ts
import * as Sentry from "@sentry/react";
import { TRANSLATIONS, type Language } from '../translations';
import { fetchWithTimeout } from '../utils/networkUtils';
import { seaNameOf } from '../utils/seaName';

// TIPUS EXPORTABLES (Per usar al Header)
export interface GeoSearchResult {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
}

export interface GeocodeResult {
  city: string;
  country: string;
  /** Mar endins, sense país: `city` és el nom del mar. */
  atSea?: boolean;
}

// CONFIGURACIÓ
const GEO_API_URL = import.meta.env.VITE_API_GEOCODING || "https://api.bigdatacloud.net/data/reverse-geocode-client";
const SEARCH_API_URL = "https://geocoding-api.open-meteo.com/v1/search";
const GEO_TIMEOUT_MS = 2000; 

interface ReverseGeocodeData {
  city?: string;
  locality?: string;
  principalSubdivision?: string;
  countryName?: string;
}

const fetchReverseGeocode = async (lat: number, lon: number, lang: Language): Promise<ReverseGeocodeData | null> => {
  const response = await Promise.race([
    fetch(`${GEO_API_URL}?latitude=${lat}&longitude=${lon}&localityLanguage=${lang}`),
    new Promise<Response>((_, reject) => 
      setTimeout(() => reject(new Error('timeout')), GEO_TIMEOUT_MS)
    )
  ]);

  if (!response || !response.ok) throw new Error('API Error');

  return await response.json() as ReverseGeocodeData | null;
};

/** «Mar Mediterrània»; si el servei no en diu el nom, «Al mar». */
const seaLabel = (data: ReverseGeocodeData, lang: Language): string => {
  const name = seaNameOf(data);
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : TRANSLATIONS[lang].atSea;
};

/**
 * Servei de geocodificació inversa (Coords -> Nom Ciutat)
 */
export const reverseGeocode = async (
  lat: number,
  lon: number,
  lang: Language = 'ca'
): Promise<GeocodeResult> => {
  
  const FALLBACK: GeocodeResult = { city: "Ubicació actual", country: "Local" };

  try {
    const data = await fetchReverseGeocode(lat, lon, lang);

    // Mar endins no hi ha país, i la localitat hi és la zona econòmica («Exclusive economic zone of Spain»).
    if (data && !data.countryName) return { city: seaLabel(data, lang), country: TRANSLATIONS[lang].atSea, atSea: true };

    // Normalització de dades amb Optional Chaining per seguretat extra
    return {
      city: data?.city || data?.locality || data?.principalSubdivision || "Ubicació desconeguda",
      country: data?.countryName || "Local"
    };
  } catch (error) {
    console.warn("Geocoding service unavailable (using fallback):", error);
    return FALLBACK;
  }
};

/**
 * El municipi d'un punt del mapa; mar endins, on no hi ha país, el nom del mar (`atSea`). null si no en sap el nom o no
 * respon.
 */
export const reverseMunicipality = async (lat: number, lon: number, lang: Language): Promise<GeocodeResult | null> => {
  try {
    const data = await fetchReverseGeocode(lat, lon, lang);
    if (!data) return null;
    if (!data.countryName) return { city: seaLabel(data, lang), country: TRANSLATIONS[lang].atSea, atSea: true };
    const city = data.city || data.locality || data.principalSubdivision;
    return city ? { city, country: data.countryName } : null;
  } catch (error) {
    console.warn("Geocoding service unavailable (map point without a name):", error);
    return null;
  }
};

/**
 * Servei de cerca de ciutats (Text -> Llista Coords)
 */
export const searchCity = async (query: string, lang: Language = 'ca'): Promise<GeoSearchResult[]> => {
    try {
        // [FIX] Abans era l'única crida de xarxa de tota l'app sense timeout: si
        // l'API es penjava, la cerca de Header.tsx es quedava en isSearching=true
        // per sempre, sense error ni possibilitat de reintent.
        // Noms en l'idioma de la interfície (abans sempre en català: un usuari en anglès hi veia "Londres").
        const response = await fetchWithTimeout(
          `${SEARCH_API_URL}?name=${encodeURIComponent(query)}&count=5&language=${encodeURIComponent(lang)}&format=json`,
          GEO_TIMEOUT_MS
        );

        if (!response.ok) throw new Error(`Geocoding Search Error: ${response.status}`);
        
        const data = await response.json();
        return data.results || [];

    } catch (error) {
        // Monitoratge d'errors centralitzat (excepte timeouts: com a alertsApi.ts,
        // un timeout de xarxa mentre l'usuari escriu és esperat, no un error a vigilar)
        const isTimeout = error instanceof Error && error.name === 'AbortError';
        console.error("Geocoding Search Error:", error);
        if (!isTimeout) {
            Sentry.captureException(error, {
                tags: { service: 'GeocodingAPI', type: 'search_failed' },
                extra: { query }
            });
        }
        return []; // Retorn segur: array buit en lloc de petar
    }
};