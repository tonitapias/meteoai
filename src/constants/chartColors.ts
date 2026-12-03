// src/constants/chartColors.ts
import type { ChartModelKey } from '../utils/hourlyChartSeries';

export interface ColorDefinition {
    color: string;
    gradientStart: string;
}

export const CHART_COLORS = {
    temp: { 
        color: '#818cf8',       // Indigo-400
        gradientStart: '#818cf8' 
    },
    rain: { 
        color: '#3b82f6',       // Blue-500
        gradientStart: '#3b82f6' 
    },
    precip: { 
        color: '#60a5fa',       // Blue-400
        gradientStart: '#2563eb' // Blue-600
    },
    wind: { 
        color: '#2dd4bf',       // Teal-400
        gradientStart: '#2dd4bf' 
    },
    cloud: { 
        color: '#94a3b8',       // Slate-400
        gradientStart: '#94a3b8' 
    },
    humidity: { 
        color: '#22d3ee',       // Cyan-400
        gradientStart: '#22d3ee' 
    },
    snowLevel: { 
        color: '#cbd5e1',       // Slate-300
        gradientStart: '#f1f5f9' // Slate-100
    },
    // Colors de referència per comparativa (ECMWF vs GFS vs ICON)
    models: {
        ecmwf: '#fb7185',      // Rose-400 [FIX] Afegit — abans hi mancava tot i que el comentari ja el preveia
        gfs: '#4ade80',        // Green-400
        icon: '#fbbf24',       // Amber-400
        // AIFS (ECMWF amb IA). Neutre a propòsit: qualsevol matís (cian, violeta) es confondria amb la línia
        // principal d'alguna mètrica (turquesa del vent, índigo de la temperatura, blau de la pluja).
        aifs: '#e2e8f0'        // Slate-200
    }
} as const;
// Els models globals als gràfics horaris (Previsió i «Compara els models»): tots en gris fi; cadascun conserva el seu
// traç per distingir-los. El marge entre models, una franja grisa.
export const CHART_MODEL_STYLE: Record<ChartModelKey, { label: string; dash: string }> = {
    ecmwf: { label: 'ECMWF', dash: '6 3' },
    gfs: { label: 'GFS', dash: '3 5' },
    icon: { label: 'ICON', dash: '1 4' },
    aifs: { label: 'AIFS', dash: '8 2 2 2' }
};
export const CHART_MODEL_LINE = '#7c879a';
export const CHART_MODEL_DOT = '#94a3b8';
export const CHART_BAND_FILL = 'rgba(148,163,184,0.12)';
