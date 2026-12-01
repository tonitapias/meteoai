// src/hooks/useCurrentConditions.ts
import { useMemo } from 'react';
import { getRealTimeWeatherCode } from '../utils/weatherLogic';
import { calculateDewPoint, extractValidArrayNum, extractValidNum } from '../utils/weatherMath';
import { calculateShortRangeAgreement } from '../utils/rules/shortRangeAgreementRules';
import { calculateEffectiveCloudCover } from '../utils/rules/cloudRules';
import { ExtendedWeatherData, StrictCurrentWeather } from '../types/weatherLogicTypes';
import { getComparisonVal } from '../utils/weatherMappers';
import { isTropicalRainGateHour } from '../utils/tropicalRainGate';
import { resolveFreezingLevel, type HourlySeries, type HourlyComparison } from '../utils/hourlyWeatherCode';

// Definim un tipus bàsic per a les dades del gràfic que necessitem aquí
type ChartDataSubset = { rain: number; snowLevel: number | null; freezingLevel?: number | null; snowInversion?: boolean }[];

// HELPER RISC ZERO
const getSafeArrNum = (arr: unknown, index: number, fallback: number = 0): number => {
    if (!Array.isArray(arr)) return fallback;
    const val = arr[index];
    return (typeof val === 'number' && !isNaN(val)) ? val : fallback;
};

export function useCurrentConditions(
    weatherData: ExtendedWeatherData | null, 
    shiftedNow: Date, 
    currentHourlyIndex: number, 
    chartData24h: ChartDataSubset
) {
  
  const minutelyPreciseData = useMemo<number[]>(() => {
    let preciseData: number[] = [];
    const minutely = weatherData?.minutely_15 as Record<string, unknown> | undefined;

    if (minutely && Array.isArray(minutely.precipitation) && Array.isArray(minutely.time)) {
        const currentMs = shiftedNow.getTime(); 
        const timesRaw = minutely.time as string[];
        let idx = -1;
        for(let i = 0; i < timesRaw.length; i++) {
            if (new Date(timesRaw[i]).getTime() > currentMs) { idx = i; break; }
        }
        const currentIdx = (idx === -1) ? timesRaw.length - 1 : Math.max(0, idx - 1);
        const precipArr = minutely.precipitation as number[];
        preciseData = precipArr.slice(currentIdx, currentIdx + 4);
    }
    const hasMinutelyRain = preciseData.some(v => v > 0);
    if (hasMinutelyRain) return preciseData;

    const hourlyPrec = weatherData?.hourly?.precipitation as number[] | undefined;
    const currentHourPrecip = hourlyPrec?.[currentHourlyIndex] || 0;
    if (currentHourPrecip > 0) {
        const estimatedQuarter = Number((currentHourPrecip / 4).toFixed(2));
        return [estimatedQuarter, estimatedQuarter, estimatedQuarter, estimatedQuarter];
    }
    return preciseData.length > 0 ? preciseData : [0,0,0,0];
  }, [weatherData, currentHourlyIndex, shiftedNow]);

  // El motor del codi (getRealTimeWeatherCode) i els seus llindars de pluja (TRACE/LIGHT/MODERATE/HEAVY, virga,
  // tempesta, neu) treballen en mm/h: a les hores rep la pluja horària (getHourlyWeatherCode). minutely_15, en canvi,
  // porta mm per quart d'hora (com ja llegeix el banner de radar, que el multiplica per 4). Sense passar-ho a mm/h,
  // l'"ara" veia la pluja 4 vegades més feble que la mateixa hora a l'evolució horària: 2 mm/h eren "pluja feble" a
  // dalt i "moderada" a la taula, i una tempesta amb CAPE alt no s'hi pintava fins als 0,4 mm/h.
  const nowRatesMmPerHour = useMemo(() => minutelyPreciseData.map(v => v * 4), [minutelyPreciseData]);

  const currentRainProbability = useMemo(() => chartData24h[0]?.rain || 0, [chartData24h]);
  // Isoterma 0 °C real de l'hora actual (la de la sèrie que llegeixen el giny i el modal de cota), o null si cap model
  // en dona. Abans es refeia com a cota + 300 m: amb la cota tallada a 0 m, una isoterma de -120 m sortia com a 300 m
  // (Kíev, 30-11-2026), i sense dades s'hi posaven 2.500 m que el giny mostrava com una cota de 2.200 m.
  const currentFreezingLevel = useMemo<number | null>(() => {
      const value = chartData24h[0]?.freezingLevel;
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }, [chartData24h]);
  const currentSnowInversion = useMemo(() => chartData24h[0]?.snowInversion === true, [chartData24h]);
  
  const currentCape = useMemo(() => getComparisonVal(weatherData?.hourly, 'cape', currentHourlyIndex) || 0, [weatherData, currentHourlyIndex]);

  // La isoterma amb què el motor decideix neu o pluja ara: la real o, si cap model en dona, la mateixa aproximació que
  // fan servir les hores de l'evolució horària (resolveFreezingLevel). Només per decidir, no es mostra: la fan servir el
  // codi d'ara i, quan el radar veu precipitació que la previsió no té, la icona i els avisos del radar (radarReality.ts).
  const currentCodeFreezingLevel = useMemo<number | null>(() => {
      if (!weatherData?.current || !weatherData?.hourly) return null;
      if (currentFreezingLevel !== null) return currentFreezingLevel;
      const elevation = typeof weatherData.elevation === 'number' ? weatherData.elevation : 0;
      const hRaw = weatherData.hourly as Record<string, unknown>;
      const currentRaw = weatherData.current as Record<string, unknown>;
      const rawTemp = extractValidNum(currentRaw.temperature_2m) ?? extractValidArrayNum(hRaw.temperature_2m, currentHourlyIndex);
      return resolveFreezingLevel(hRaw as HourlySeries, currentHourlyIndex, elevation, rawTemp, weatherData.hourlyComparison as HourlyComparison);
  }, [weatherData, currentHourlyIndex, currentFreezingLevel]);

  const effectiveWeatherCode = useMemo(() => {
      if (!weatherData?.current || !weatherData?.hourly || currentCodeFreezingLevel === null) return null;
      const elevation = typeof weatherData.elevation === 'number' ? weatherData.elevation : 0;

      // DOCTRINA RISC ZERO: Enriquiment de la telemetria
      // El node 'current' d'OpenMeteo sol venir sense CAPE, sense capes de núvols detallades i sense visibilitat.
      // Injectem les dades de l'array horari per donar-li a l'Orquestrador tot el context termodinàmic.
      const hRaw = weatherData.hourly as Record<string, unknown>;
      const idx = currentHourlyIndex;
      const currentRaw = weatherData.current as Record<string, unknown>;

      const enrichedCurrent = {
          ...currentRaw,
          cape: currentRaw.cape ?? currentCape,
          visibility: currentRaw.visibility ?? getSafeArrNum(hRaw.visibility, idx, 10000),
          // null (no 0) si falta: la porta de boira (resolveFog) només s'aplica amb dada real.
          cloud_cover_low: currentRaw.cloud_cover_low ?? extractValidArrayNum(hRaw.cloud_cover_low, idx),
          cloud_cover_mid: currentRaw.cloud_cover_mid ?? getSafeArrNum(hRaw.cloud_cover_mid, idx, 0),
          cloud_cover_high: currentRaw.cloud_cover_high ?? getSafeArrNum(hRaw.cloud_cover_high, idx, 0),
          precipitation: currentRaw.precipitation ?? getSafeArrNum(hRaw.precipitation, idx, 0),
          relative_humidity_2m: currentRaw.relative_humidity_2m ?? getSafeArrNum(hRaw.relative_humidity_2m, idx, 50),
      } as unknown as StrictCurrentWeather;

      // Mateix filtre de pluja tropical que l'hora actual de l'evolució horària (vegeu utils/tropicalRainGate.ts).
      // La isoterma per decidir neu o pluja: currentCodeFreezingLevel.
      return getRealTimeWeatherCode(enrichedCurrent, nowRatesMmPerHour, currentRainProbability, currentCodeFreezingLevel, elevation,
          { tropicalRainGate: isTropicalRainGateHour(hRaw, idx) });
  }, [weatherData, nowRatesMmPerHour, currentRainProbability, currentCodeFreezingLevel, currentHourlyIndex, currentCape]);

  // % efectiu de núvols d'"ara" (mateixa font i ponderació que el codi de cel): serveix perquè la icona i
  // l'etiqueta triïn la variant "molt ennuvolat" amb el mateix valor que va decidir el codi.
  const effectiveCloudCover = useMemo(() => {
      if (!weatherData?.current || !weatherData?.hourly) return null;
      const hRaw = weatherData.hourly as Record<string, unknown>;
      const currentRaw = weatherData.current as Record<string, unknown>;
      const layer = (key: string) => {
          const own = extractValidNum(currentRaw[key]);
          return own !== null ? own : extractValidArrayNum(hRaw[key], currentHourlyIndex);
      };
      const low = layer('cloud_cover_low');
      const mid = layer('cloud_cover_mid');
      const high = layer('cloud_cover_high');
      if (low === null && mid === null && high === null) return null;
      return calculateEffectiveCloudCover(low ?? 0, mid ?? 0, high ?? 0);
  }, [weatherData, currentHourlyIndex]);

  const weeklyExtremes = useMemo(() => {
    const minTemps = weatherData?.daily?.temperature_2m_min;
    const maxTemps = weatherData?.daily?.temperature_2m_max;
    if (!Array.isArray(minTemps) || !Array.isArray(maxTemps) || minTemps.length === 0) {
        return { min: 0, max: 40 }; 
    }
    return { 
        min: Math.min(...(minTemps as number[])), 
        max: Math.max(...(maxTemps as number[]))
    };
  }, [weatherData]);

  const currentDewPoint = useMemo(() => calculateDewPoint(weatherData?.current?.temperature_2m || 0, weatherData?.current?.relative_humidity_2m || 0), [weatherData]);
  
  // Acord entre models de les 6 hores de l'"ANÀLISI METEO IA | +6H" (vegeu shortRangeAgreementRules.ts). Abans era la
  // fiabilitat del dia 0 sencer, que de nit jutjava hores ja passades. null = no es pot comparar (sense insígnia).
  const reliability = useMemo(
      () => calculateShortRangeAgreement(weatherData?.hourly, weatherData?.hourlyComparison, currentHourlyIndex),
      [weatherData, currentHourlyIndex]
  );
  
  // La fase lunar ja no es calcula aquí: amb `shiftedNow` (hora local desplaçada) anava desfasada
  // tantes hores com el fus horari, i ningú no la llegia. La del giny surt de DetailWidgetsGrid (hora real).
  const barometricTrend = useMemo(() => ({ trend: 'steady', val: 0 }), []); 

  return {
      minutelyPreciseData, currentRainProbability, currentFreezingLevel, currentCodeFreezingLevel, currentSnowInversion,
      effectiveWeatherCode, effectiveCloudCover, currentCape, weeklyExtremes, 
      currentDewPoint, reliability, barometricTrend
  };
}