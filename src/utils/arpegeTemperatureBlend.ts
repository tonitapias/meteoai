// src/utils/arpegeTemperatureBlend.ts
// Temperatura de les hores en què la previsió seria l'ARPEGE sol: la mitjana d'ARPEGE, ICON i ECMWF IFS 9 km (tots dos ja
// arriben a la petició de comparació, vegeu API_COMPARISON_MODELS).
//
// ON PASSA: el best_match d'Open-Meteo és Météo-France entre 42,10-51,32° N i 6,18° O-8,35° E, fora d'on arriben ICON-D2,
// KNMI i UK Met Office (codi obert d'Open-Meteo, i comprovat en viu el 26-12-2026 a 40 llocs): l'Empordà, Olot, Berga, tot
// el Pirineu i Andorra, el nord d'Espanya, Bretanya, Nantes i Marsella. Quan s'acaba l'AROME (~45 h vista) la sèrie passa
// a l'ARPEGE fins a ~95 h vista, i després a ECMWF IFS 9 km. A Girona, Barcelona, Lió o París la sèrie és ICON i aquí no
// es toca res.
//
// PER QUÈ: l'ARPEGE hi fa les nits massa càlides (mínima +2,8 °C de biaix a l'Empordà i el Pirineu; a l'estiu falla de
// 4,6 °C de mitjana). VERIFICAT (des. 2026) contra 11 estacions de la XEMA del Meteocat al nord de 42° N (Roses, Castelló
// d'Empúries, Cabanes, Banyoles, Olot, Sort, la Pobla de Segur, el Pont de Suert, la Seu d'Urgell, Puigcerdà i Vielha) i
// els METAR de Bilbao, Bordeus, Marsella, Nantes i Perpinyà:
//   - un any (21-12-2025 – 20-12-2026) a 3 dies vista, XEMA, contra l'ARPEGE amb el pes d'AIFS que hi tocava: mínima 3,01 →
//     2,21 °C (-26 %, IC 95 % per setmanes [-30, -22], 11 d'11 estacions), hora a hora 2,21 → 1,80 (-19 % [-22, -15], 11
//     d'11), màxima 1,51 → 1,41 (-6 % [-10, -3], 8 d'11). La mínima i l'hora a hora milloren a totes quatre estacions de
//     l'any (mínima: estiu -38 %, hivern -10 %); la màxima, neutra a la primavera i a la tardor;
//   - 48 passades senceres (juny – desembre 2026) simulades com les mostra l'app, amb la rampa d'AIFS i la correcció
//     d'inversió: hora a hora entre -21 i -25 % a tots els trams, també l'últim (96-102 h de la passada), a les 11 de la
//     XEMA, i entre -15 i -24 % als aeroports. A les hores amb correcció d'inversió, igual que abans (-1 % [-11, +6]).
//
// EN LLOC D'AIFS, no a sobre: aquestes hores no porten la rampa d'aifsTemperatureBlend (que comença a 72 h). Amb pesos
// d'AIFS del 25 % la màxima hi perdia el que guanyava (+5 % contra l'ARPEGE amb AIFS); per això les hores queden marcades
// amb ARPEGE_BLEND_KEY.
//
// ALTERNATIVES DESCARTADES: ICON + ECMWF sense l'ARPEGE (mínima una mica millor, però la màxima no millora) i ICON sol
// (màxima pitjor al Pirineu, +16 %). Afegir l'ARPEGE on la sèrie és ICON empitjora la màxima i la mínima (24 aeroports, +6 i
// +8 %). La pluja no es toca: hi canviarien la icona i la probabilitat, i els tres models hi encerten gairebé igual.
//
// LÍMITS: un sol any. No s'aplica fora de la zona de l'AROME HD de l'app: a la Costa Blava (ICON-2I) la sèrie també passa a
// l'ARPEGE, però no s'hi ha mesurat.
import { REGIONAL_TEMP_FLAG_KEY, selectRegionalModel } from '../constants/regionalModels';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { hoursAheadOfNow, shiftHourlyTemperature, type NumericSeries } from './hourlyTemperatureShift';
import { extractValidNum } from './weatherMath';

/** Clau sintètica de `hourly` (1 = sí, null = no): la temperatura de l'hora és la mitjana d'ARPEGE, ICON i ECMWF. */
export const ARPEGE_BLEND_KEY = 'arpege_blend_temperature';

/** Zona on el best_match d'Open-Meteo pot ser Météo-France. */
const METEOFRANCE_ZONE = { minLat: 42.1, maxLat: 51.32, minLon: -6.18, maxLon: 8.35 } as const;

/**
 * Hores vista entre les quals es busca l'ARPEGE. L'AROME acaba entre 41 i 48 h vista (passades de 51 h que arriben unes
 * 3-4 h després i es renoven cada 3-6 h): abans, una sèrie que no és ni ICON ni ECMWF és l'AROME, també si la petició del
 * model regional ha fallat. L'ARPEGE acaba a 102 h de la passada, més ~3 h de transició cap a l'ECMWF.
 */
export const ARPEGE_START_HOURS = 40;
export const ARPEGE_END_HOURS = 108;

/**
 * Hores que calen perquè el tram compti com a ARPEGE (n'hi ha unes 45). Menys són una transició entre dues versions d'ICON
 * (París, Pau: 3-8 h) o el final del KNMI (Lille, Dunkerque: ~11 h).
 */
const MIN_ARPEGE_HOURS = 24;

const IDENTITY_FIELDS = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'wind_speed_10m'] as const;
const MIN_IDENTITY_FIELDS = 2;

/** El punt és a la zona on la sèrie principal passa de l'AROME a l'ARPEGE. */
export const isArpegeBlendZone = (lat: number | null | undefined, lon: number | null | undefined): boolean => {
    if (typeof lat !== 'number' || typeof lon !== 'number' || isNaN(lat) || isNaN(lon)) return false;
    const z = METEOFRANCE_ZONE;
    if (lat < z.minLat || lat >= z.maxLat || lon < z.minLon || lon >= z.maxLon) return false;
    return selectRegionalModel(lat, lon)?.id === 'AROME_HD';
};

/** La sèrie principal és aquest model a l'hora `i`: tots els camps que porten tots dos són idèntics. */
const isSameModel = (hourly: Record<string, unknown>, other: Record<string, unknown> | undefined, i: number): boolean => {
    let compared = 0;
    for (const field of IDENTITY_FIELDS) {
        const own = extractValidNum((hourly[field] as NumericSeries | undefined)?.[i]);
        const theirs = extractValidNum(other?.[field]);
        if (own === null || theirs === null) continue;
        if (own !== theirs) return false;
        compared++;
    }
    return compared >= MIN_IDENTITY_FIELDS;
};

/**
 * Posa la mitjana d'ARPEGE, ICON i ECMWF a la temperatura del tram en què la sèrie principal és l'ARPEGE, i en marca les
 * hores. S'ha de cridar amb la temperatura encara crua del model (abans de la barreja amb AIFS). No muta les dades d'entrada.
 */
export const injectArpegeTemperatureBlend = (
    data: ExtendedWeatherData,
    lat: number | null | undefined,
    lon: number | null | undefined
): ExtendedWeatherData => {
    if (!isArpegeBlendZone(lat, lon)) return data;
    const hourly = data?.hourly as unknown as Record<string, unknown> | undefined;
    const icon = data?.hourlyComparison?.icon;
    const ecmwf = data?.hourlyComparison?.ecmwf;
    const hoursAhead = hoursAheadOfNow(data);
    if (!hourly || !hoursAhead || !Array.isArray(icon) || !Array.isArray(ecmwf)) return data;

    const regionalHours = hourly[REGIONAL_TEMP_FLAG_KEY] as NumericSeries | undefined;
    const inReach = (i: number): boolean => {
        const h = hoursAhead[i];
        return h !== null && h > ARPEGE_START_HOURS && h <= ARPEGE_END_HOURS && regionalHours?.[i] !== 1;
    };
    // El tram va de la primera a l'última hora que no són ni ICON ni ECMWF: una hora enmig que hi coincideixi per atzar també
    // és de l'ARPEGE i, si quedés fora, la corba hi faria un salt.
    const arpegeHours = hoursAhead.flatMap((_, i) =>
        inReach(i) && !isSameModel(hourly, icon[i], i) && !isSameModel(hourly, ecmwf[i], i) ? [i] : []);
    if (arpegeHours.length < MIN_ARPEGE_HOURS) return data;
    const first = arpegeHours[0];
    const last = arpegeHours[arpegeHours.length - 1];

    const flags: NumericSeries = hoursAhead.map(() => null);
    const blended = shiftHourlyTemperature(data, (i, own) => {
        if (i < first || i > last || !inReach(i)) return null;
        const a = extractValidNum(icon[i]?.temperature_2m);
        const b = extractValidNum(ecmwf[i]?.temperature_2m);
        if (a === null || b === null) return null;
        flags[i] = 1;
        return (own + a + b) / 3 - own;
    });
    if (blended === data) return data;

    return { ...blended, hourly: { ...blended.hourly, [ARPEGE_BLEND_KEY]: flags } as ExtendedWeatherData['hourly'] };
};
