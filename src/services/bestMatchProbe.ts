// src/services/bestMatchProbe.ts
// Consulta NOMÉS del panell de depuració (components/DebugPanel.tsx): quin model és el best_match d'Open-Meteo a cada
// hora, quan les dades de l'app no ho diuen (Météo-France a Roses, UK Met Office a Londres, JMA a Tòquio...; vegeu
// utils/forecastProvenance.ts). Demana el best_match i els models que pot ser, amb els camps d'identitat, i els compara.
import { API_FORECAST_DAYS, API_FORECAST_TIMEOUT, OPEN_METEO_FORECAST_URL } from '../constants/apiConfig';
import { BEST_MATCH_MODEL_NAMES, IDENTITY_FIELDS, matchingModelsByTime } from '../utils/forecastProvenance';
import { fetchWithTimeout } from '../utils/networkUtils';
import { withPlaceTimeZone } from './coastTimeZone';

export const BEST_MATCH_PROBE_MODELS: ReadonlyArray<string> = Object.keys(BEST_MATCH_MODEL_NAMES);

/** Hora local ("2026-12-09T10:00") → models idèntics al best_match aquella hora. */
export const probeBestMatch = async (lat: number, lon: number): Promise<Map<string, string[]>> => {
    const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        hourly: IDENTITY_FIELDS.join(','),
        models: ['best_match', ...BEST_MATCH_PROBE_MODELS].join(','),
        wind_speed_unit: 'kmh',
        precipitation_unit: 'mm',
        forecast_days: API_FORECAST_DAYS
    });
    const json = await withPlaceTimeZone(lat, lon, async (timezone) => {
        params.set('timezone', timezone);
        const response = await fetchWithTimeout(`${OPEN_METEO_FORECAST_URL}?${params}`, API_FORECAST_TIMEOUT);
        if (!response.ok) throw new Error(`best_match probe: HTTP ${response.status}`);
        return await response.json() as { hourly?: Record<string, unknown> };
    });
    return matchingModelsByTime(json.hourly ?? {}, BEST_MATCH_PROBE_MODELS);
};
