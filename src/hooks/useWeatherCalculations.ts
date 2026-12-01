// src/hooks/useWeatherCalculations.ts
import { useMemo } from 'react';
import { getShiftedDate } from '../utils/weatherMath';
import { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { getHourCodesByDate, type HourlySeries } from '../utils/hourlyWeatherCode';
import { buildDaySky } from '../utils/daySky';
import { WeatherUnit } from '../utils/formatters';

// ELS NOUS MICRO-HOOKS
import { useChartData } from './useChartData';
import { useCurrentConditions } from './useCurrentConditions';

export function useWeatherCalculations(weatherData: ExtendedWeatherData | null, unit: WeatherUnit, now: Date) {
  
  // 1. Càlcul bàsic del temps (Protecció Tàctica contra fusos horaris nuls o invàlids)
  const shiftedNow = useMemo(() => {
    if (!weatherData || typeof weatherData.timezone !== 'string') return now;
    try {
        return getShiftedDate(now, weatherData.timezone);
    } catch (e) {
        console.warn("Timezone resolution failed, falling back to local time:", e);
        return now; // Fallback d'emergència
    }
  }, [weatherData, now]);

  // Càlcul Segur de l'Índex Horari (Zero Type Assertions, prevenció de crash per Strings)
  const currentHourlyIndex = useMemo(() => {
     if (!weatherData?.hourly || !Array.isArray(weatherData.hourly.time) || !weatherData?.current?.time) {
         return 0;
     }

     const apiCurrentTimeStr = weatherData.current.time;
     
     // Evitem fallades si l'API decideix enviar un timestamp en lloc d'un string ISO
     if (typeof apiCurrentTimeStr !== 'string') return 0;

     // 1a Passada: Cerca exacta
     const exactIdx = weatherData.hourly.time.findIndex(
         (t: unknown) => typeof t === 'string' && t === apiCurrentTimeStr
     );
     if (exactIdx !== -1) return exactIdx;

     // 2a Passada: Cerca parcial (comprovant la longitud per no rebentar el slice)
     const currentHourStr = apiCurrentTimeStr.length >= 13 ? apiCurrentTimeStr.slice(0, 13) : '';
     if (!currentHourStr) return 0;

     const partialIdx = weatherData.hourly.time.findIndex(
         (t: unknown) => typeof t === 'string' && t.startsWith(currentHourStr)
     );
     
     return partialIdx !== -1 ? partialIdx : 0;
  }, [weatherData]);

  // 2. Orquestració dels mòduls
  const { chartData24h, chartDataFull, chartSeries } = useChartData(weatherData, currentHourlyIndex, unit);

  const {
    minutelyPreciseData, currentRainProbability, currentFreezingLevel, currentCodeFreezingLevel, currentSnowInversion, effectiveWeatherCode, effectiveCloudCover,
    currentCape, weeklyExtremes, currentDewPoint, reliability, barometricTrend
  } = useCurrentConditions(weatherData, shiftedNow, currentHourlyIndex, chartData24h);

  // Codis del motor de totes les hores, per dia: la previsió setmanal en tria la icona amb els mateixos
  // codis filtrats que l'evolució horària (vegeu resolveDailyCode).
  const dayHourCodes = useMemo(() => {
    if (!weatherData?.hourly) return {};
    const elevation = typeof weatherData.elevation === 'number' ? weatherData.elevation : 0;
    return getHourCodesByDate(weatherData.hourly as unknown as HourlySeries, elevation, weatherData.hourlyComparison);
  }, [weatherData]);

  // La franja del cel de cada dia (sol, núvol, pluja... de 00 a 24 h) amb aquests mateixos codis.
  const daySky = useMemo(
    () => buildDaySky(weatherData?.hourly as unknown as HourlySeries | undefined, dayHourCodes),
    [weatherData, dayHourCodes]
  );

  // 3. Retornem exactament el mateix objecte de sempre (Contracte intacte cap a la UI)
  // Memoitzat: arriba al context de l'app (state.calculations). Un objecte nou a cada render de l'App (obrir un modal,
  // un avís...) feia canviar el context i tornava a renderitzar tot el tauler (INP).
  return useMemo(() => ({
    shiftedNow,
    minutelyPreciseData,
    currentRainProbability,
    currentFreezingLevel,
    currentCodeFreezingLevel,
    currentSnowInversion,
    effectiveWeatherCode,
    effectiveCloudCover,
    barometricTrend,
    currentCape,
    currentDewPoint,
    reliability,
    chartData24h,
    chartDataFull,
    chartSeries,
    dayHourCodes,
    daySky,
    weeklyExtremes
  }), [
    shiftedNow, minutelyPreciseData, currentRainProbability, currentFreezingLevel, currentCodeFreezingLevel, currentSnowInversion, effectiveWeatherCode,
    effectiveCloudCover, barometricTrend, currentCape, currentDewPoint, reliability, chartData24h, chartDataFull,
    chartSeries, dayHourCodes, daySky, weeklyExtremes
  ]);
}