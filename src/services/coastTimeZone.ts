// src/services/coastTimeZone.ts
// L'hora d'un punt del mar. A partir de 12 milles de la costa, Open-Meteo (timezone=auto) dona l'hora nàutica, que va per
// franges de 15° de longitud: davant de la Costa Brava, la universal, una hora menys que a terra (dues a l'estiu). Qui mira
// el temps allà vol l'hora de la costa. Aquí es busca quina és la més propera i les dades es tornen a demanar amb la seva
// zona: no n'hi ha prou de desplaçar les hores, perquè la màxima i la mínima del dia són de mitjanit a mitjanit.
import { OPEN_METEO_FORECAST_URL } from '../constants/apiConfig';
import { fetchWithTimeout } from '../utils/networkUtils';

const TIMEOUT_MS = 4000;
/** Després d'una fallada no es torna a preguntar fins al cap d'una estona: totes les dades d'una càrrega van amb la mateixa hora. */
const RETRY_AFTER_MS = 60_000;

// Vuit punts a cada distància, fins a poc menys de 200 milles, que és on arriben les aigües d'un país. Més enllà, a alta
// mar, l'hora nàutica és la que toca.
const RINGS_KM = [40, 80, 160, 300] as const;
const DIRECTIONS = 8;
const KM_PER_DEGREE = 111.2;

/** «Etc/GMT», «Etc/GMT+5»...: la zona que té el mar que no és de cap país. */
export const isNauticalZone = (timezone: unknown): boolean => typeof timezone === 'string' && timezone.startsWith('Etc/GMT');

/** Els punts del voltant, de l'anell més proper al més llunyà. */
export const coastProbePoints = (lat: number, lon: number): { lat: number; lon: number }[] =>
  RINGS_KM.flatMap((km) => Array.from({ length: DIRECTIONS }, (_, i) => {
    const bearing = (i * 2 * Math.PI) / DIRECTIONS;
    const reach = km / KM_PER_DEGREE;
    const pointLat = Math.max(-89, Math.min(89, lat + reach * Math.cos(bearing)));
    const pointLon = lon + (reach * Math.sin(bearing)) / Math.cos((pointLat * Math.PI) / 180);
    return { lat: pointLat, lon: ((((pointLon + 180) % 360) + 360) % 360) - 180 };
  }));

/** La zona que més surt a l'anell més proper on n'hi ha alguna de terra; null si no n'hi ha cap. `zones`: una per punt. */
export const nearestCoastZone = (zones: readonly unknown[]): string | null => {
  for (let start = 0; start < zones.length; start += DIRECTIONS) {
    const votes = new Map<string, number>();
    for (const zone of zones.slice(start, start + DIRECTIONS)) {
      if (typeof zone === 'string' && zone && !isNauticalZone(zone)) votes.set(zone, (votes.get(zone) ?? 0) + 1);
    }
    const [winner] = [...votes].sort((a, b) => b[1] - a[1]);
    if (winner) return winner[0];
  }
  return null;
};

const askCoastZone = async (lat: number, lon: number): Promise<string | null> => {
  const points = coastProbePoints(lat, lon);
  const params = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(2)).join(','),
    longitude: points.map((p) => p.lon.toFixed(2)).join(','),
    current: 'temperature_2m',
    timezone: 'auto',
  });
  const response = await fetchWithTimeout(`${OPEN_METEO_FORECAST_URL}?${params}`, TIMEOUT_MS);
  if (!response.ok) throw new Error(`coast time zone: HTTP ${response.status}`);
  const places = await response.json() as unknown;
  if (!Array.isArray(places)) throw new Error('coast time zone: unexpected answer');
  return nearestCoastZone(places.map((place: { timezone?: unknown } | null) => place?.timezone));
};

// Els punts del mar ja consultats en aquesta sessió. La previsió, la qualitat de l'aire i el model regional del mateix punt
// en comparteixen la resposta: s'alineen pel text de l'hora i han d'anar tots amb la mateixa zona.
const seaPoints = new Map<string, Promise<string | null>>();
const keyOf = (lat: number, lon: number): string => `${lat.toFixed(4)},${lon.toFixed(4)}`;

const coastZone = (lat: number, lon: number): Promise<string | null> => {
  const key = keyOf(lat, lon);
  let zone = seaPoints.get(key);
  if (!zone) {
    zone = askCoastZone(lat, lon).catch((error: unknown) => {
      console.warn('Coast time zone unavailable (nautical time instead):', error);
      setTimeout(() => seaPoints.delete(key), RETRY_AFTER_MS);
      return null;
    });
    seaPoints.set(key, zone);
  }
  return zone;
};

/**
 * Una petició a Open-Meteo amb les hores del lloc. `request` rep el valor del paràmetre `timezone`: 'auto' i, si la resposta
 * diu que el punt és al mar, un altre cop amb la zona de la costa més propera. Sense costa a prop, queda la nàutica.
 */
export const withPlaceTimeZone = async <T>(lat: number, lon: number, request: (timezone: string) => Promise<T>): Promise<T> => {
  const asked = seaPoints.get(keyOf(lat, lon));
  if (asked) return request((await asked) ?? 'auto');

  const data = await request('auto');
  if (!isNauticalZone((data as { timezone?: unknown } | null)?.timezone)) return data;
  const zone = await coastZone(lat, lon);
  return zone ? request(zone) : data;
};
