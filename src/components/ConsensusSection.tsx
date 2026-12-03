// src/components/ConsensusSection.tsx
// «Què hi veu l'HD» a Previsió: el model regional d'alta resolució contra el marge dels quatre models globals, d'ara fins on
// arriba el regional (vegeu ConsensusWidget i utils/hdDivergence.ts).
//
// Fins al 03/12/2026 demanava a part el best_match d'Open-Meteo (useGlobalModel) per comparar-hi l'hora d'ara. Ara tot surt
// de la previsió que ja hi ha (el model regional i ECMWF, GFS, ICON i AIFS arriben a la mateixa resposta): cap petició més,
// cap espera, i també funciona amb la previsió desada sense connexió.
import { useMemo } from 'react';
import { REGIONAL_MODELS, isRegionalModelActive, selectRegionalModel } from '../constants/regionalModels';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import type { Language } from '../translations';
import type { WeatherUnit } from '../utils/formatters';
import { buildHdDivergence, buildHdSeries } from '../utils/hdDivergence';
import type { HourlyChartSeries } from '../utils/hourlyChartSeries';
import { ConsensusWidget } from './widgets/ConsensusWidget';
import { ConsensusInactiveWidget } from './widgets/ConsensusInactiveWidget';

interface ConsensusSectionProps {
  weatherData: ExtendedWeatherData;
  lang: Language;
  unit?: WeatherUnit;
  /** Classe del contenidor. */
  className?: string;
}

const coordinate = (location: unknown, key: 'latitude' | 'longitude'): number | undefined => {
  const value = location && typeof location === 'object' ? (location as Record<string, unknown>)[key] : undefined;
  return typeof value === 'number' ? value : undefined;
};

export default function ConsensusSection({ weatherData, lang, unit = 'C', className = 'w-full' }: ConsensusSectionProps) {
  const series = useMemo(() => buildHdSeries(weatherData), [weatherData]);
  const divergence = useMemo(() => (series ? buildHdDivergence(series.primary, series.comparison) : null), [series]);
  // La sèrie dels gràfics retallada a les hores de la comparació (les que dibuixa el carril), per a «Compara els models».
  const comparisonSeries = useMemo<HourlyChartSeries | null>(() => {
    if (!series || !divergence) return null;
    const n = divergence.hours.length;
    const comparison = series.comparison
      ? Object.fromEntries(Object.entries(series.comparison).map(([k, v]) => [k, v.slice(0, n)])) as HourlyChartSeries['comparison']
      : null;
    return { primary: series.primary.slice(0, n), comparison };
  }, [series, divergence]);

  if (!weatherData.current) return null;

  // El model que ha fet la previsió (current.source) i, si no n'hi ha, el que cobreix la ubicació.
  const source = weatherData.current.source;
  const covering = selectRegionalModel(coordinate(weatherData.location, 'latitude'), coordinate(weatherData.location, 'longitude'));
  const regional = isRegionalModelActive(source) ? REGIONAL_MODELS.find(m => m.label === source) ?? covering : covering;

  if (!regional) {
    return <div className={className}><ConsensusInactiveWidget lang={lang} reason="no-coverage" /></div>;
  }
  if (!divergence || !comparisonSeries) {
    return <div className={className}><ConsensusInactiveWidget lang={lang} reason="unavailable" /></div>;
  }

  return (
    <div className={className}>
      <ConsensusWidget
        divergence={divergence}
        series={comparisonSeries}
        lang={lang}
        unit={unit}
        regionalModelLabel={regional.label}
        resolutionKm={regional.resolutionKm}
      />
    </div>
  );
}
