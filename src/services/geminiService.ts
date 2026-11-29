// src/services/geminiService.ts
import { ExtendedWeatherData, StrictCurrentWeather, type ShortRangeAgreement } from '../types/weatherLogicTypes';
import { prepareContextForAI } from '../utils/aiContext';
import { getHourlyWeatherCode, getHourlyEffectiveCloudCover, getHourlyDisplayTemp, type HourlySeries } from '../utils/hourlyWeatherCode';
import { isMostlyCloudy } from '../utils/rules/cloudRules';
import { isRawWinterCodePlausible, isSleetCode, isSnowCode } from '../utils/rules/winterRules';
import { resolveDustAdvisory, type DustKind } from '../utils/rules/aerosolRules';
import { getInversionCorrectedApparent, getInversionCorrectedTemp } from '../utils/rules/temperatureCorrections';
import { getSafeMonthFromIso, resolveLocalDate } from '../utils/weatherMath';
import { snowfallCmForHour } from '../utils/engineSnowfall';

// Codis representatius per passar el tipus de cada hora (neu / aiguaneu) a snowfallCmForHour: la mateixa relació
// (7 cm per 10 mm; l'aiguaneu, la meitat) que la neu de la llista, la tira i el detall.
const SNOW_CODE_FOR_SUMMARY = 73;
const SLEET_CODE_FOR_SUMMARY = 68;
import * as Sentry from "@sentry/react";
import { cacheService } from './cacheService';
import { compassPhraseCa, lightningBand, lightningMinutesAgo, LIGHTNING_NEAR_KM, type LightningNearby } from './lightningService';
import { polishAiText } from '../utils/aiTextPolish';
import { fetchWorker } from './workerBase';
import {
    GEMINI_PROXY_URL, 
    AI_CACHE_TTL 
} from '../constants/aiConfig';

// --- CONTRACTE D'INTERFÍCIES (RISC ZERO AMB MÀXIMA PRECISIÓ TÈRMICA) ---

export type TacticalRiskLevel = 'GREEN' | 'AMBER' | 'RED';
export type TacticalHazardType = 'NONE' | 'WIND' | 'RAIN' | 'THERMAL' | 'HEAT' | 'COLD' | 'CONVECTIVE' | 'VISIBILITY' | 'SNOW_ICE' | 'AIR_QUALITY';
export type TacticalTipCategory = 'SKY' | 'THERMAL' | 'WIND' | 'HAZARD';

export interface TacticalTip {
    category: TacticalTipCategory;
    text: string;
}

/**
 * Fenomen concret darrere d'un perill de codi (tempesta, neu, boira...), de l'avís d'aerosols o dels llamps observats
 * a prop (`lightning`: `value` = km al llamp més proper).
 */
export type RiskDetailEvent = 'storm' | 'storm_hail' | 'snow' | 'sleet' | 'freezing' | 'rime' | 'fog' | 'dust' | 'particles' | 'lightning';

/**
 * Per què el tallafocs veu aquest nivell: el valor pic de la finestra (ratxa, mm/h, temperatura) i la seva hora, o la
 * primera hora del fenomen. El bàner "Motiu" en fa una línia amb xifres que no surten de la IA.
 */
export interface RiskDetail {
    level: TacticalRiskLevel;
    hazard: TacticalHazardType;
    /** "17:00"; null si l'avís és d'ara mateix (aerosols). */
    hour: string | null;
    /** km/h, mm/h o °C; null en els perills de codi. */
    value: number | null;
    /** Llindar del tallafocs que fa saltar aquest nivell (mateixes unitats que `value`). */
    threshold: number | null;
    event: RiskDetailEvent | null;
}

export interface AICacheData {
    risk_level: TacticalRiskLevel;
    hazard_type: TacticalHazardType;
    tactical_reasoning?: string;
    text: string;
    tips: TacticalTip[];
    // Quin motor ha generat aquesta anàlisi. Es guarda també a la cache,
    // així una resposta servida des de cache manté la seva procedència real.
    engine?: 'gemini' | 'groq' | 'emergency' | 'unknown';
    // Només si el tallafocs ha vist el perill final al nivell final: si la IA en veu un altre (o més greu),
    // aquestes xifres no l'expliquen. Es guarda amb la resposta perquè quadri amb el text de la mateixa finestra.
    risk_detail?: RiskDetail;
}

interface RawLLMResponse {
    risk_level?: unknown;
    hazard_type?: unknown;
    tactical_reasoning?: unknown;
    text?: unknown;
    tips?: unknown;
}

type LocatableData = {
    latitude?: number;
    longitude?: number;
    location?: { latitude?: number; longitude?: number };
    timezone?: string;
    utc_offset_seconds?: number;
    model?: string;
    model_name?: string;
};

interface ModelTacticalInfo {
    name: string;
    type: 'HD_LOCAL' | 'GLOBAL' | 'ESTANDARD';
    description: string;
}

/**
 * RESOLUCIÓ HORÀRIA (BLINDADA CONTRA DOUBLE-OFFSET I COMPATIBLE AMB fusos horaris)
 */
const getTacticalHourStr = (
    timeRaw: number | string, 
    timezone?: string, 
    utcOffsetSeconds?: number
): string => {
    try {
        if (typeof timeRaw === 'string') {
            const hasExplicitTz = timeRaw.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(timeRaw);
            if (!hasExplicitTz) {
                const match = timeRaw.match(/T?(\d{2}:\d{2})/);
                if (match && match[1]) {
                    return match[1];
                }
            }
        }

        if (timezone && typeof timeRaw === 'number') {
            const formatter = new Intl.DateTimeFormat('ca-ES', {
                timeZone: timezone,
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            });
            return formatter.format(new Date(timeRaw * 1000));
        }

        if (timezone && typeof timeRaw === 'string') {
            const date = new Date(timeRaw);
            if (!isNaN(date.getTime())) {
                const formatter = new Intl.DateTimeFormat('ca-ES', {
                    timeZone: timezone,
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false
                });
                return formatter.format(date);
            }
        }

        if (typeof timeRaw === 'number') {
            const offset = utcOffsetSeconds ?? 0;
            const locationDate = new Date((timeRaw + offset) * 1000);
            const hours = locationDate.getUTCHours().toString().padStart(2, '0');
            const minutes = locationDate.getUTCMinutes().toString().padStart(2, '0');
            return `${hours}:${minutes}`;
        }

        return "--:--";
    } catch {
        return "--:--";
    }
};

/**
 * IDENTIFICACIÓ CLARA DE MODELS
 */
const getTacticalModelInfo = (weatherData: ExtendedWeatherData): ModelTacticalInfo => {
    try {
        const safeData = weatherData as unknown as Record<string, unknown>;
        const currentObj = safeData.current as Record<string, unknown> | undefined;
        const hourlyObj = safeData.hourly as Record<string, unknown> | undefined;

        const rawModel = safeData.model ?? safeData.model_name ?? currentObj?.model ?? hourlyObj?.model ?? "Estàndard";
        const modelStr = String(rawModel).trim();
        const modelLower = modelStr.toLowerCase();

        if (/arome|wrf|harmonie|icon_d2|icon-d2|ukmo_2km|hrrr|cosmo/i.test(modelLower)) {
            return {
                name: modelStr.toUpperCase(),
                type: 'HD_LOCAL',
                description: "Model d'alta precisió local. Molt fiable per a vents de vall, orografia i tempestes ràpides."
            };
        }

        if (/ecmwf|gfs|icon|gem|cfs|arpege/i.test(modelLower)) {
            return {
                name: modelStr.toUpperCase(),
                type: 'GLOBAL',
                description: "Model global general. Molt fiable per veure l'evolució del dia i estabilitat regional."
            };
        }

        return {
            name: modelStr !== "Estàndard" ? modelStr : "Model Integrat",
            type: 'ESTANDARD',
            description: "Dades meteorològiques combinades d'alta precisió."
        };
    } catch {
        return {
            name: "Model Integrat",
            type: 'ESTANDARD',
            description: "Dades meteorològiques combinades d'alta precisió."
        };
    }
};

/**
 * DESXIFRATGE WMO ENTENEDOR
 */
const getTacticalWeatherDescription = (code: number | null | undefined, temp: number | null | undefined = null, cloudCover: number | null | undefined = null): string => {
    if (code === null || code === undefined) return "Estat del cel no determinat";
    
    const isFreezing = temp !== null && temp !== undefined && temp <= 3.0;

    switch (code) {
        case 0: return "Cel ras / Completament serè";
        // Sense "(pocs núvols)": un 43 % efectiu pot ser un vel de núvols alts al 100 %, i la IA hi deia "cel tapat".
        case 1: return "Majoritàriament serè";
        // Mateix criteri que la capçalera i les icones: dins del 2, per sobre de CLOUDS.MOSTLY_CLOUDY és "molt ennuvolat".
        case 2: return isMostlyCloudy(code, cloudCover) ? "Molt ennuvolat (cel majoritàriament tapat, amb clarianes)" : "Parcialment ennuvolat (cel variable)";
        case 3: return "Cobert (cel completament tapat)";
        case 45: return "Boira o boira baixa (Visibilitat reduïda)";
        case 48: return !isFreezing ? "Boira densa o humitat alta" : "Boira gebradora (Risc de gel o gebre)";
        case 51:
        case 53:
        case 55: return "Plugim feble o continu";
        case 56:
        case 57: return !isFreezing ? "Plugim intens" : "Plugim gelant (Risc de gel humit al terra)";
        case 61:
        case 63:
        case 65: return "Pluja contínua (Feble, moderada o forta)";
        case 66:
        case 67: return !isFreezing ? "Pluja contínua intensa" : "Pluja gelant (Risc alt de gel al terra)";
        // Aiguaneu (68 feble, 69 moderat/fort): el deriva l'app (Open-Meteo no el publica) a la franja
        // 1-4 °C amb la cota de gel prop del terra. Sense aquest cas la IA rebia el text literal "Codi WMO 69".
        case 68:
        case 69: return "Aiguaneu (Pluja i neu barrejades; superfícies relliscoses)";
        case 71:
        case 73:
        case 75: return !isFreezing ? "Pluja moderada o intensa" : "Nevada contínua (Feble, moderada o copiosa)";
        case 77: return !isFreezing ? "Ruixats febles" : "Neu granulada / Granissa feble";
        case 80:
        case 81:
        case 82: return "Ruixats o xàfecs de pluja (Arribada ràpida)";
        case 85:
        case 86: return !isFreezing ? "Ruixats de pluja intensos" : "Ruixats de neu intensos o torb";
        case 95: return "Tempesta (Risc de llamps i vent fort)";
        case 96:
        case 99: return "Tempesta forta amb pedra o granissa";
        default: return `Codi WMO ${code}`;
    }
};

/**
 * ANÀLISI DE QUALITAT DE L'AIRE (AQI)
 * Les bandes viuen en una sola taula: la descripció que llegeix la IA i la banda que entra a la clau de cache
 * (vegeu getGeminiAnalysis) surten de la mateixa font, i no es poden desincronitzar.
 */
const AQI_BANDS: Record<'EU' | 'US', ReadonlyArray<{ max: number; label: string }>> = {
    EU: [
        { max: 20, label: 'Bona / Aire net' },
        { max: 40, label: 'Acceptable' },
        { max: 60, label: 'Moderada / Regular' },
        { max: 80, label: 'Deficient / Mala qualitat' },
        { max: 100, label: 'Molt deficient / Precaució gent sensible' },
    ],
    US: [
        { max: 50, label: 'Bona / Aire net' },
        { max: 100, label: 'Moderada / Acceptable' },
        { max: 150, label: 'Desfavorable per a persones sensibles' },
        { max: 200, label: 'Deficient / Insalubre' },
    ],
};
const AQI_ALERT_LABEL: Record<'EU' | 'US', string> = {
    EU: "ALERTA: Qualitat de l'aire dolenta / Contaminació alta",
    US: "ALERTA: Qualitat de l'aire dolenta / Pols o calima alta",
};

/** Índex de banda (0 = la millor; bands.length = "ALERTA"), o -1 si no hi ha dada. */
const getAqiBandIndex = (aqi: number | null | undefined, scale: 'EU' | 'US'): number => {
    if (aqi === null || aqi === undefined || aqi < 0) return -1;
    const idx = AQI_BANDS[scale].findIndex(b => aqi <= b.max);
    return idx === -1 ? AQI_BANDS[scale].length : idx;
};

const getTacticalAqiDescription = (aqi: number | null | undefined, scale: 'EU' | 'US' = 'EU'): string => {
    const band = getAqiBandIndex(aqi, scale);
    if (band === -1) return "N/D";
    const label = band < AQI_BANDS[scale].length ? AQI_BANDS[scale][band].label : AQI_ALERT_LABEL[scale];
    return `${aqi} (${label})`;
};

/**
 * CONFORT TÈRMIC CONCÌS I DIRECTE
 */
const getTacticalComfortDescription = (
    temp: number | null | undefined, 
    apparentTemp: number | null | undefined, 
    humidity: number | null | undefined
): string => {
    if (temp === null || temp === undefined || apparentTemp === null || apparentTemp === undefined) {
        return "Dades de temperatura incompletes";
    }
    
    const diff = apparentTemp - temp;
    const humStr = (humidity !== null && humidity !== undefined) ? `${humidity}%` : "N/D";

    if (temp >= 24 && diff >= 2.0) {
        if (apparentTemp >= 38) {
            return `ALERTA PER CALOR INTENSA (Sensació: ${apparentTemp.toFixed(1)}°C | Humitat: ${humStr})`;
        }
        if (apparentTemp >= 32) {
            return `CALOR I XAFOGOR (Sensació: ${apparentTemp.toFixed(1)}°C | Humitat: ${humStr})`;
        }
        return `Calor humida (Sensació: ${apparentTemp.toFixed(1)}°C | Humitat: ${humStr})`;
    }

    if (temp <= 12 && diff <= -2.5) {
        return `FRED INTENS PEL VENT (Sensació: ${apparentTemp.toFixed(1)}°C | Humitat: ${humStr})`;
    }

    return `Confort tèrmic normal (Sensació: ${apparentTemp.toFixed(1)}°C | Humitat: ${humStr})`;
};

/**
 * --- TALLAFOCS DETERMINISTA (DOCTRINA RISC ZERO) ---
 */
// Compartida entre la intervenció normal (resposta fresca de la IA) i la
// revalidació sobre una resposta servida des de cache — vegeu getGeminiAnalysis.
const RISK_HIERARCHY: Record<TacticalRiskLevel, number> = { 'GREEN': 0, 'AMBER': 1, 'RED': 2 };

/** Latitud de la ubicació (sense ella no es pot saber quin hemisferi és a l'hivern); undefined si falta. */
const resolveLatitude = (weatherData: ExtendedWeatherData): number | undefined => {
    const d = weatherData as unknown as LocatableData;
    const lat = d.latitude ?? d.location?.latitude;
    return typeof lat === 'number' && !isNaN(lat) ? lat : undefined;
};

const round1 = (n: number): number => Math.round(n * 10) / 10;

// La temperatura d'"ara" va amb un decimal (el tallafocs i la IA han de veure que -0,5 °C és sota zero), però el text ha de
// dir la xifra de la capçalera: amb "17.5°C" la IA escrivia "17 °C" sota un 18° (Girona, 26-10-2026).
const shownTempNote = (t: number): string => (Number.isInteger(t) ? '' : ` (a la pantalla: ${Math.round(t)}°C)`);

/** Pluja horària mínima per comptar l'hora com "amb pluja": el mateix 0,2 mm que usa l'app per dir que plou (aiContext.calculateIsRaining). */
const RAIN_HOUR_MIN_MM = 0.2;

/**
 * Certesa de la pluja de la finestra, ja en la paraula que tria el verb del text ("plourà", "pot ploure"...). Abans la IA
 * només rebia les hores i la quantitat del model i ho afirmava tot ("comença una pluja de 2.4 mm/h que continuarà fins a
 * les 22:00") tant amb un 30 % de probabilitat com amb un 90 %. Els models petits no passen bé de percentatges a paraules,
 * així que la paraula hi arriba feta, amb l'escala habitual dels serveis meteorològics sobre la probabilitat calibrada
 * de l'app (rainEvidence.ts).
 */
export type RainCertainty = 'POC PROBABLE' | 'POSSIBLE' | 'PROBABLE' | 'MOLT PROBABLE';
const RAIN_CERTAINTY_SCALE: ReadonlyArray<RainCertainty> = ['POC PROBABLE', 'POSSIBLE', 'PROBABLE', 'MOLT PROBABLE'];

/** Probabilitat (%) a partir de la qual s'esmenta la pluja encara que el model principal no en tregui cap hora. */
const RAIN_MENTION_MIN_PROB = 20;

/**
 * `maxProb`: probabilitat horària màxima de la finestra (%); `modelRain`: alguna hora amb pluja apreciable al model.
 * Si la insígnia de l'anàlisi diu que la pluja és dubtosa, el text del costat no la pot donar per més segura: com a molt
 * PROBABLE ("Pluja dubtosa", ambre) o POSSIBLE ("Pluja incerta", vermella), i com a mínim POC PROBABLE (els models
 * globals en veuen on el principal no). null = no s'esmenta la pluja.
 */
export const resolveRainCertainty = (maxProb: number, modelRain: boolean, agreement: ShortRangeAgreement | null): RainCertainty | null => {
    let index = modelRain || maxProb >= RAIN_MENTION_MIN_PROB
        ? (maxProb >= 80 ? 3 : maxProb >= 60 ? 2 : maxProb >= 40 ? 1 : 0)
        : -1;
    if (agreement && agreement.level !== 'high' && (agreement.cause === 'rain' || agreement.cause === 'both')) {
        index = Math.min(Math.max(index, 0), agreement.level === 'low' ? 1 : 2);
    }
    return index >= 0 ? RAIN_CERTAINTY_SCALE[index] : null;
};

/**
 * Intensitat de la pluja en paraula (escala d'AEMET, mm/h), que és com la diu el text: "2.4 mm/h" no ho entén qui no és
 * del ram, i el decimal d'un sol model és una precisió que no té (rainEvidence.ts: 0,1 mm i 3 mm previstos donen gairebé
 * la mateixa freqüència de pluja observada).
 */
const rainIntensityWord = (mmPerHour: number): string =>
    mmPerHour <= 2 ? 'feble' : mmPerHour <= 15 ? 'moderada' : mmPerHour <= 30 ? 'forta' : mmPerHour <= 60 ? 'molt forta' : 'torrencial';

/** La part de temperatura de la insígnia: amb "Temperatura ±N°" al costat, el text no pot donar els graus futurs per exactes. */
const temperatureReliabilityLine = (agreement: ShortRangeAgreement | null): string | null => {
    if (!agreement) return null;
    if (agreement.level !== 'high' && (agreement.cause === 'temp' || agreement.cause === 'both')) {
        const margin = agreement.tempMarginC !== null ? `, marge ±${agreement.tempMarginC}°C` : '';
        // L'ordre va a la mateixa línia, com la dels llamps: lluny de les xifres, Flash-Lite la seguia una de cada dues vegades.
        return `Fiabilitat de la temperatura: incerta (els models no hi coincideixen${margin}): les temperatures que vindran, digues-les en aproximat`;
    }
    return 'Fiabilitat de la temperatura: alta (els models hi coincideixen)';
};

/** Llindars del tallafocs: els mateixos que el prompt del worker. El detall del bàner "Motiu" els cita. */
const FIREWALL_THRESHOLDS = {
    GUST_AMBER: 50, GUST_RED: 80,       // km/h, >=
    RAIN_AMBER: 5, RAIN_RED: 20,        // mm/h, >= AMBER, > RED
    HEAT_AMBER: 35, HEAT_RED: 40,       // °C, >=
    COLD_AMBER: 0, COLD_RED: -10        // °C, <=
} as const;

/** Ratxa (km/h) a partir de la qual el text de la IA l'ha de citar i no pot dir que el vent és suau (regla VENT del worker). */
const GUST_MENTION_KMH = 40;

interface DeterministicRisk {
    risk: TacticalRiskLevel;
    hazard: TacticalHazardType | null;
    /**
     * Un detall per a CADA perill que el tallafocs ha vist, al nivell màxim d'aquell perill. No només el que guanya:
     * amb neu i temperatura sota zero alhora, el tallafocs es queda la neu (es mira abans a cada hora) però la IA pot
     * triar el fred al mateix nivell, i el bàner "Motiu: fred" també s'ha de poder explicar.
     */
    details: Partial<Record<TacticalHazardType, RiskDetail>>;
}

/**
 * Finestra de 6 hores que avaluen la IA i el tallafocs: de l'hora en curs a 6 hores més enllà. L'hora en curs és la
 * de current.time dins hourly.time, comparada per hora ("2026-11-23T23"), com la tira de l'app (findNowIndex) i
 * l'anàlisi local (resolveNowIndex): current.time va per quarts d'hora ("23:15") i les hores de la sèrie, en punt.
 * Abans, si no hi havia una hora idèntica, es prenia la primera POSTERIOR: a les 23:15 la finestra començava a les
 * 00:00 de l'endemà, la línia "més enllà" prenia l'endemà per avui i deia "demà" d'una ratxa de dos dies després
 * (dilluns a les 23:15, les de dimecres; 24/11/2026). Si l'hora en curs no és a la sèrie, la primera posterior i,
 * sense current.time, la primera que no ha passat fa més de 30 min. Abans era una funció interna de
 * getGeminiAnalysis; és aquí perquè l'anàlisi provisional (evaluateRulesRisk) miri exactament les mateixes hores.
 */
const computeEvalWindow = (weatherData: ExtendedWeatherData): { start: number; end: number } => {
    if (!weatherData.hourly || !Array.isArray(weatherData.hourly.time) || weatherData.hourly.time.length === 0) {
        return { start: 0, end: 0 };
    }
    const times = weatherData.hourly.time;
    const currentTimeRaw = (weatherData.current as Record<string, unknown> | undefined)?.time;
    const utcOffset = (weatherData as unknown as LocatableData).utc_offset_seconds;
    let startIndex = -1;

    if (currentTimeRaw !== undefined && currentTimeRaw !== null) {
        startIndex = times.findIndex(t => t === currentTimeRaw);
        if (startIndex === -1 && typeof currentTimeRaw === 'string' && currentTimeRaw.length >= 13) {
            const hourKey = currentTimeRaw.slice(0, 13);
            startIndex = times.findIndex(t => typeof t === 'string' && t.slice(0, 13) === hourKey);
        }
        if (startIndex === -1 && typeof currentTimeRaw === 'string') {
            startIndex = times.findIndex(t => String(t).localeCompare(String(currentTimeRaw)) >= 0);
        }
    }

    if (startIndex === -1) {
        const nowMs = Date.now();
        const utcOffsetMs = (utcOffset || 0) * 1000;

        startIndex = times.findIndex(t => {
            if (typeof t === 'number') {
                return (t * 1000) >= nowMs - (30 * 60 * 1000);
            } else {
                const str = String(t);
                const hasTz = str.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(str);
                if (hasTz) {
                    return new Date(str).getTime() >= nowMs - (30 * 60 * 1000);
                } else {
                    const fakeUtcMs = new Date(`${str}Z`).getTime();
                    const trueUtcMs = fakeUtcMs - utcOffsetMs;
                    return !isNaN(trueUtcMs) && trueUtcMs >= nowMs - (30 * 60 * 1000);
                }
            }
        });
    }

    if (startIndex === -1) startIndex = 0;
    const endIndex = Math.min(startIndex + 6, times.length);
    return { start: startIndex, end: endIndex };
};

/**
 * Moment del dia d'una hora local (0-23), amb els noms que fa servir el text: abans la IA només rebia "DIA" o "NIT" i a
 * Puigcerdà, a les 20:27, escrivia "Cap al vespre, el cel es cobrirà" quan ja era vespre (auditoria d'UX del
 * 16/11/2026, M1).
 */
export const dayPartCa = (hour: number): string =>
    hour < 6 ? 'matinada' : hour < 12 ? 'matí' : hour < 15 ? 'migdia' : hour < 20 ? 'tarda' : hour < 23 ? 'vespre' : 'nit';

const WEEKDAYS_CA = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];

/** El dia d'avui a la població: el de current.time i, si no n'hi ha, el de la primera hora de la finestra. */
const resolveLocalToday = (weatherData: ExtendedWeatherData, start: number): string | null => {
    const utcOffset = (weatherData as unknown as LocatableData).utc_offset_seconds;
    const times = (weatherData.hourly as { time?: unknown[] } | undefined)?.time;
    return resolveLocalDate((weatherData.current as Record<string, unknown> | undefined)?.time, utcOffset)
        ?? (Array.isArray(times) ? resolveLocalDate(times[start], utcOffset) : null);
};

const dateParts = (date: string): [number, number, number] => date.split('-').map(Number) as [number, number, number];

/** Dies de `from` a `to` (dates locals "2026-11-23"): 0 el mateix dia, 1 l'endemà. */
const daysBetween = (from: string, to: string): number => {
    const [fy, fm, fd] = dateParts(from);
    const [ty, tm, td] = dateParts(to);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
};

/** "2026-11-23" + 1 → "2026-11-24". */
const addDays = (date: string, days: number): string => {
    const [y, m, d] = dateParts(date);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** "dimecres 25/11". */
const weekdayDateCa = (date: string): string => {
    const [y, m, d] = dateParts(date);
    return `${WEEKDAYS_CA[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
};

/**
 * Com rep la IA el dia d'una hora: "avui", "demà (dimarts 24/11)" o "dimecres 25/11". El dia el calcula el codi a partir
 * de la data local de cada hora: la IA no l'ha de deduir (desfasament temporal del 24/11/2026: dilluns a les 23:15 deia
 * "demà" d'unes ratxes de dimecres).
 */
export const dayLabelCa = (date: string, today: string): string => {
    const diff = daysBetween(today, date);
    return diff === 0 ? 'avui' : diff === 1 ? `demà (${weekdayDateCa(date)})` : weekdayDateCa(date);
};

/**
 * Fenòmens importants de MÉS ENLLÀ de la finestra de 6 hores, fins a 48 hores: tempesta, neu, pluja forta (>= 5 mm/h) o
 * ratxes fortes (>= 50 km/h). Per a cada fenomen, cada dia amb la seva franja (primera i última hora) i el seu pic:
 * "ratxes fortes demà (dimarts 24/11) cap a les 06:00 (fins a 55 km/h) i dimecres 25/11 de 12:00 a 18:00 (fins a
 * 75 km/h)". Abans només hi havia la primera hora i el pic de les 48 hores, que podia ser d'un altre dia: amb 55 km/h
 * dimarts i 75 dimecres, deia "demà cap a les 06:00 (fins a 75 km/h)". Abans encara, la IA només veia 6 hores: a Buenos
 * Aires, amb una tempesta i 24 mm l'endemà, el text deia "temps tranquil" (M1). No toca el nivell de risc, que continua
 * sent el de les 6 hores. null si no n'hi ha cap (o les hores no tenen data).
 */
export const describeBeyondWindow = (weatherData: ExtendedWeatherData, start: number, end: number): string | null => {
    const hourly = weatherData.hourly as unknown as HourlySeries | undefined;
    const times = (weatherData.hourly as { time?: unknown[] } | undefined)?.time;
    if (!hourly || !Array.isArray(times)) return null;
    const located = weatherData as unknown as LocatableData;
    const elevation = typeof weatherData.elevation === 'number' ? weatherData.elevation : 0;
    const precipArr = hourly.precipitation as (number | null)[] | undefined;
    const gustsArr = hourly.wind_gusts_10m as (number | null)[] | undefined;
    const today = resolveLocalToday(weatherData, start);
    if (!today) return null;

    type Kind = 'tempesta' | 'neu' | 'pluja forta' | 'ratxes fortes';
    interface DaySpan { date: string; first: number; last: number; peak: number | null }
    const found = new Map<Kind, DaySpan[]>();
    const note = (kind: Kind, i: number, value: number | null) => {
        const date = resolveLocalDate(times[i], located.utc_offset_seconds);
        if (!date) return;
        const spans = found.get(kind) ?? [];
        const span = spans.find(s => s.date === date);
        if (!span) {
            spans.push({ date, first: i, last: i, peak: value });
            found.set(kind, spans);
            return;
        }
        span.last = i;
        if (value !== null && (span.peak === null || value > span.peak)) span.peak = value;
    };
    const last = Math.min(start + 48, times.length);
    for (let i = end; i < last; i++) {
        const code = getHourlyWeatherCode(hourly, i, elevation, weatherData.hourlyComparison);
        if (code !== null && code >= 95) note('tempesta', i, null);
        else if (code !== null && isSnowCode(code)) note('neu', i, null);
        const mm = precipArr?.[i];
        if (typeof mm === 'number' && mm >= FIREWALL_THRESHOLDS.RAIN_AMBER) note('pluja forta', i, mm);
        const gust = gustsArr?.[i];
        if (typeof gust === 'number' && gust >= FIREWALL_THRESHOLDS.GUST_AMBER) note('ratxes fortes', i, gust);
    }
    if (found.size === 0) return null;

    const hourOf = (i: number): string => getTacticalHourStr(times[i] as string | number, located.timezone, located.utc_offset_seconds);
    /**
     * El dia del pic més fort d'un fenomen, si en té més d'un i un pic és més alt que tots els altres; si no, -1. Amb
     * 55 km/h dimarts i 75 dimecres, la IA (3 de 3 crides reals, 24/11/2026) només esmentava el primer dia: el codi li
     * marca quin no es pot deixar.
     */
    const strongestSpan = (spans: DaySpan[]): number => {
        const peaks = spans.map(s => (s.peak !== null ? Math.round(s.peak) : null));
        if (peaks.filter(p => p !== null).length < 2) return -1;
        const top = Math.max(...peaks.filter((p): p is number => p !== null));
        return peaks.filter(p => p === top).length === 1 ? peaks.indexOf(top) : -1;
    };
    const describeSpan = (kind: Kind, span: DaySpan, strongest: boolean): string => {
        const unit = kind === 'pluja forta' ? ' mm/h' : kind === 'ratxes fortes' ? ' km/h' : '';
        const when = span.first === span.last ? `cap a les ${hourOf(span.first)}` : `de ${hourOf(span.first)} a ${hourOf(span.last)}`;
        const peak = span.peak !== null ? ` (fins a ${Math.round(span.peak)}${unit}${strongest ? '; el pic més fort' : ''})` : '';
        return `${dayLabelCa(span.date, today)} ${when}${peak}`;
    };
    return [...found.entries()]
        .sort((a, b) => a[1][0].first - b[1][0].first)
        .slice(0, 3)
        .map(([kind, spans]) => {
            const strongest = strongestSpan(spans);
            return `${kind} ${spans.map((span, k) => describeSpan(kind, span, k === strongest)).join(' i ')}`;
        })
        .join('; ');
};

/** El detall del tallafocs només explica la resposta final si n'ha vist el mateix perill al mateix nivell. */
const matchingRiskDetail = (evaluation: DeterministicRisk, level: TacticalRiskLevel, hazard: TacticalHazardType): RiskDetail | undefined => {
    const detail = evaluation.details[hazard];
    return detail && detail.level === level ? detail : undefined;
};

/**
 * `dustKind`: l'avís de pols/partícules d'ARA (resolveDustAdvisory). El prompt del worker diu que amb la línia
 * "Aerosols" el risc és AMBER / AIR_QUALITY, però Gemini Flash-Lite no ho complia de manera estable: amb les
 * mateixes dades sortia GREEN, GREEN i AMBER en tres crides seguides, i segons l'idioma. Com la resta de perills,
 * la regla és determinista aquí i la IA només la redacta.
 */
const evaluateDeterministicRisk = (
    weatherData: ExtendedWeatherData,
    startIndex: number,
    endIndex: number,
    dustKind: DustKind = null,
    lightning: LightningNearby | null = null
): DeterministicRisk => {
    let maxRisk: TacticalRiskLevel = 'GREEN';
    let detectedHazard: TacticalHazardType | null = null;
    // Per a cada perill vist: el seu nivell màxim i la primera hora (i fenomen) amb aquest nivell.
    const seen: Partial<Record<TacticalHazardType, { level: TacticalRiskLevel; index: number | null; event: RiskDetailEvent | null }>> = {};
    const details: Partial<Record<TacticalHazardType, RiskDetail>> = {};

    try {
        const hourly = weatherData.hourly as unknown as HourlySeries | undefined;
        if (!hourly) return { risk: 'GREEN', hazard: null, details };

        const wmoArr = (hourly.weather_code ?? hourly.weathercode) as (number | null)[] | undefined;
        const gustsArr = hourly.wind_gusts_10m as (number | null)[] | undefined;
        const precipArr = hourly.precipitation as (number | null)[] | undefined;
        const freezingArr = hourly.freezing_level_height as (number | null)[] | undefined;
        const snowfallArr = hourly.snowfall as (number | null)[] | undefined;
        const elevation = typeof weatherData.elevation === 'number' ? weatherData.elevation : 0;
        const latitude = resolveLatitude(weatherData);

        const upgradeRisk = (newRisk: TacticalRiskLevel, newHazard: TacticalHazardType, index: number | null, event: RiskDetailEvent | null = null) => {
            const hierarchy = { 'GREEN': 0, 'AMBER': 1, 'RED': 2 };
            // Només sobreescrivim l'hazard quan la severitat puja estrictament,
            // o quan encara no n'hi ha cap assignat. Abans, un '>=' feia que
            // dues hores amb el mateix nivell de risc "es robessin" l'hazard
            // l'una a l'altra segons l'ordre del bucle (guanyava sempre la
            // darrera detectada, no la primera).
            if (hierarchy[newRisk] > hierarchy[maxRisk]) {
                maxRisk = newRisk;
                detectedHazard = newHazard;
            } else if (detectedHazard === null && hierarchy[newRisk] === hierarchy[maxRisk]) {
                detectedHazard = newHazard;
            }
            const previous = seen[newHazard];
            if (!previous || hierarchy[newRisk] > hierarchy[previous.level]) {
                seen[newHazard] = { level: newRisk, index, event };
            }
        };

        // Llamps observats a prop ara mateix (Meteosat-12): abans del bucle perquè, en un empat d'AMBER, una tempesta
        // que ja hi és tingui preferència sobre la que el model preveu més tard (i sobre un vent o una pluja genèrics).
        if (lightning && lightning.nearestKm <= LIGHTNING_NEAR_KM) upgradeRisk('AMBER', 'CONVECTIVE', null, 'lightning');

        for (let i = startIndex; i < endIndex; i++) {
            const wmo = wmoArr?.[i];
            const gust = gustsArr?.[i];
            // La temperatura que veu l'usuari (amb la correcció d'inversió), no la crua del model: una nit serena i
            // en calma d'hivern amb +2 °C al model i -1 °C a la pantalla és una nit de gelada, i la IA no la veia.
            const temp = getHourlyDisplayTemp(hourly, i, latitude);
            const precip = precipArr?.[i];

            // Tempesta i neu/gel: es mantenen sobre el codi BRUT del model (doctrina "les dades
            // crues sempre guanyen": és millor un avís de més que un de menys).
            // Excepte quan és físicament impossible (neu a 10 °C amb la cota de gel a 1600 m): isRawWinterCodePlausible.
            const rawSevere = wmo !== undefined && wmo !== null;
            if (rawSevere && (wmo === 95 || wmo === 96 || wmo === 99)) upgradeRisk(wmo === 99 ? 'RED' : 'AMBER', 'CONVECTIVE', i, wmo === 95 ? 'storm' : 'storm_hail');
            else if (rawSevere && [56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(wmo as number)
                && isRawWinterCodePlausible(wmo as number, temp, freezingArr?.[i], elevation, snowfallArr?.[i])) {
                upgradeRisk('AMBER', 'SNOW_ICE', i, [56, 57, 66, 67].includes(wmo as number) ? 'freezing' : 'snow');
            }
            else {
                // Boira: NOMÉS si la política de boira la confirma (senyal del model + saturació
                // de superfície, vegeu visibilityRules.resolveFog). El codi 45/48 brut d'ICON
                // dona ~4 vegades més hores de boira de les reals i posava AMBER a la ciutat
                // amb el cel serè; el mateix codi que veu l'usuari a la icona és el que compta.
                const engineCode = getHourlyWeatherCode(hourly, i, elevation, weatherData.hourlyComparison);
                // La gebradora (48) diposita gebre i deixa gel a terra: el risc dominant és el de gel.
                if (engineCode === 48) upgradeRisk('AMBER', 'SNOW_ICE', i, 'rime');
                else if (engineCode === 45) upgradeRisk('AMBER', 'VISIBILITY', i, 'fog');
                // Aiguaneu (68/69): el deriva l'app a partir d'un codi de pluja brut (Open-Meteo no el publica),
                // així que el filtre del codi brut d'aquí dalt no el veu. Pluja i neu barrejades a 1-4 °C deixen
                // les superfícies relliscoses (mateix perill que la neu o el gel), i és el que veu l'usuari.
                else if (engineCode !== null && isSleetCode(engineCode)) upgradeRisk('AMBER', 'SNOW_ICE', i, 'sleet');
            }

            // Pluja en mm/h independent del codi WMO (abans no hi havia cap
            // comprovació de precipitació aquí: una pluja contínua forta sense
            // classificar-se com a tempesta no activava mai el tallafocs).
            // Es comprova després del WMO perquè, si la mateixa hora ja és
            // CONVECTIVE/SNOW_ICE/VISIBILITY, aquell hazard més específic té
            // preferència sobre un "RAIN" genèric quan empaten en severitat.
            if (typeof precip === 'number') {
                if (precip > FIREWALL_THRESHOLDS.RAIN_RED) upgradeRisk('RED', 'RAIN', i);
                else if (precip >= FIREWALL_THRESHOLDS.RAIN_AMBER) upgradeRisk('AMBER', 'RAIN', i);
            }

            if (typeof gust === 'number') {
                if (gust >= FIREWALL_THRESHOLDS.GUST_RED) upgradeRisk('RED', 'WIND', i);
                else if (gust >= FIREWALL_THRESHOLDS.GUST_AMBER) upgradeRisk('AMBER', 'WIND', i);
            }

            if (typeof temp === 'number') {
                if (temp >= FIREWALL_THRESHOLDS.HEAT_RED) upgradeRisk('RED', 'HEAT', i);
                else if (temp >= FIREWALL_THRESHOLDS.HEAT_AMBER) upgradeRisk('AMBER', 'HEAT', i);
                // -10 °C: el llindar RED del prompt del worker (T <= -10°C). Aquí hi havia -8, més antic que el prompt.
                else if (temp <= FIREWALL_THRESHOLDS.COLD_RED) upgradeRisk('RED', 'COLD', i);
                else if (temp <= FIREWALL_THRESHOLDS.COLD_AMBER) upgradeRisk('AMBER', 'COLD', i);
            }
        }

        // Després del bucle: en un empat d'AMBER, un perill meteorològic (vent, pluja...) té preferència sobre l'aire.
        if (dustKind !== null) upgradeRisk('AMBER', 'AIR_QUALITY', null, dustKind);

        for (const [hazard, s] of Object.entries(seen) as [TacticalHazardType, NonNullable<typeof seen[TacticalHazardType]>][]) {
            details[hazard] = s.event === 'lightning' && lightning
                ? { level: s.level, hazard, event: 'lightning', hour: null, value: lightning.nearestKm, threshold: LIGHTNING_NEAR_KM }
                : buildRiskDetail(weatherData, hourly, startIndex, endIndex, s.level, hazard, s.index, s.event);
        }
    } catch (e) {
        console.warn("⚠️ Error en l'avaluació matemàtica del tallafocs", e);
    }

    return { risk: maxRisk, hazard: detectedHazard, details };
};

/**
 * El nivell de risc de les regles (el tallafocs) per a les mateixes 6 hores que llegeix la IA: el perill i el detall
 * del bàner "Motiu" inclosos. És el de l'anàlisi provisional (useWeatherAI), la que es veu mentre la IA respon, quan
 * no respon i amb la previsió desada. Abans l'anàlisi provisional no portava cap nivell i la insígnia posava AMBER
 * ("Avís precaució") per defecte: a Barcelona, de nit i sense res, sortia l'avís i uns segons després "Temps tranquil"
 * (auditoria d'UX del 16/11/2026, A3). Com que la resposta final és sempre el màxim entre la IA i aquestes regles,
 * l'avís provisional ja no pot ser més alt que el final.
 */
export const evaluateRulesRisk = (
    weatherData: ExtendedWeatherData,
    dustKind: DustKind = null,
    lightning: LightningNearby | null = null
): { risk_level: TacticalRiskLevel; hazard_type: TacticalHazardType; risk_detail?: RiskDetail } => {
    const { start, end } = computeEvalWindow(weatherData);
    const evaluation = evaluateDeterministicRisk(weatherData, start, end, dustKind, lightning);
    if (evaluation.hazard === null) return { risk_level: evaluation.risk, hazard_type: 'NONE' };
    return {
        risk_level: evaluation.risk,
        hazard_type: evaluation.hazard,
        risk_detail: matchingRiskDetail(evaluation, evaluation.risk, evaluation.hazard)
    };
};

/**
 * Xifra i hora d'un perill que ha vist el tallafocs. Vent, pluja i temperatura citen el PIC de la finestra (el que
 * també dona el "RESUM CALCULAT" a la IA, així el text i el bàner diuen el mateix número); els perills de codi
 * (tempesta, neu, boira...) citen la primera hora del fenomen.
 */
const buildRiskDetail = (
    weatherData: ExtendedWeatherData,
    hourly: HourlySeries,
    startIndex: number,
    endIndex: number,
    level: TacticalRiskLevel,
    hazard: TacticalHazardType,
    firstIndex: number | null,
    event: RiskDetailEvent | null
): RiskDetail => {
    const located = weatherData as unknown as LocatableData;
    const times = (weatherData.hourly as { time?: unknown[] } | undefined)?.time;
    const hourAt = (i: number | null): string | null => {
        const t = i !== null ? times?.[i] : undefined;
        return typeof t === 'string' || typeof t === 'number' ? getTacticalHourStr(t, located.timezone, located.utc_offset_seconds) : null;
    };
    const isRed = level === 'RED';

    /** Primer índex amb el valor extrem de la finestra (`pick` retorna true si `a` és més extrem que `b`). */
    const peak = (valueAt: (i: number) => number | null, pick: (a: number, b: number) => boolean) => {
        let best: { i: number; v: number } | null = null;
        for (let i = startIndex; i < endIndex; i++) {
            const v = valueAt(i);
            if (v !== null && (best === null || pick(v, best.v))) best = { i, v };
        }
        return best;
    };
    const numAt = (arr: unknown) => (i: number): number | null => {
        const v = (arr as (number | null)[] | undefined)?.[i];
        return typeof v === 'number' ? v : null;
    };
    const latitude = resolveLatitude(weatherData);
    const max = (a: number, b: number) => a > b;
    const min = (a: number, b: number) => a < b;

    const fromPeak = (best: { i: number; v: number } | null, threshold: number): RiskDetail => ({
        level, hazard, event: null, threshold,
        hour: best ? hourAt(best.i) : null,
        value: best ? round1(best.v) : null
    });

    switch (hazard) {
        case 'WIND':
            return fromPeak(peak(numAt(hourly.wind_gusts_10m), max), isRed ? FIREWALL_THRESHOLDS.GUST_RED : FIREWALL_THRESHOLDS.GUST_AMBER);
        case 'RAIN':
            return fromPeak(peak(numAt(hourly.precipitation), max), isRed ? FIREWALL_THRESHOLDS.RAIN_RED : FIREWALL_THRESHOLDS.RAIN_AMBER);
        case 'HEAT':
            return fromPeak(peak(i => getHourlyDisplayTemp(hourly, i, latitude), max), isRed ? FIREWALL_THRESHOLDS.HEAT_RED : FIREWALL_THRESHOLDS.HEAT_AMBER);
        case 'COLD':
            return fromPeak(peak(i => getHourlyDisplayTemp(hourly, i, latitude), min), isRed ? FIREWALL_THRESHOLDS.COLD_RED : FIREWALL_THRESHOLDS.COLD_AMBER);
        default:
            return { level, hazard, event, hour: hourAt(firstIndex), value: null, threshold: null };
    }
};

interface WindowRow {
    /** "17:00", o "demà 02:00" si l'hora ja és de l'endemà (vegeu rowHourLabel). */
    hour: string;
    temp: number | null;
    gust: number | null;
    precip: number;
    prob: number;
    /** Què cau, segons el codi de cel de l'hora (el de les icones). */
    kind: 'pluja' | 'neu' | 'aiguaneu';
}

/**
 * Xifres exactes de la finestra (mínima/màxima, ratxa màxima, pluja total/pic/inici/final), calculades aquí.
 * Abans la IA les havia de treure de la taula i les llegia malament: amb 14, 17, 20 i 23 mm/h escrivia
 * "acumulacions de 23 mil·límetres" quan en queien ~80, i amb pluja a partir de les 12:00 deia "intermitent"
 * sense cap hora. Els models petits no sumen ni troben màxims de manera fiable.
 */
const buildWindowSummary = (rows: WindowRow[], rainCertainty: RainCertainty | null, agreement: ShortRangeAgreement | null): string => {
    if (rows.length === 0) return '';
    const lines: string[] = [];
    const at = (i: number) => (i === 0 ? `${rows[i].hour}, ara` : rows[i].hour);

    const temps = rows.map((r, i) => ({ i, v: r.temp })).filter((x): x is { i: number; v: number } => x.v !== null);
    if (temps.length > 0) {
        const lo = temps.reduce((a, b) => (b.v < a.v ? b : a));
        const hi = temps.reduce((a, b) => (b.v > a.v ? b : a));
        // Graus enters, com els mostra la tira de 24 h: el prompt demana copiar aquestes xifres "tal qual" i "sense decimals",
        // i amb "14.9°C" aquí la IA escrivia "baixarà fins a 14.9°C" sota una tira que deia 15°.
        lines.push(`Temperatura: mínima ${Math.round(lo.v)}°C (${at(lo.i)}) | màxima ${Math.round(hi.v)}°C (${at(hi.i)})`);
    }

    const gusts = rows.map((r, i) => ({ i, v: r.gust })).filter((x): x is { i: number; v: number } => x.v !== null);
    if (gusts.length > 0) {
        const top = gusts.reduce((a, b) => (b.v > a.v ? b : a));
        // Amb ratxes de 40 km/h o més, la instrucció va a la mateixa línia (Flash-Lite hi fa més cas que a les regles):
        // a Girona va escriure "el vent serà suau" amb la targeta marcant ratxes de 44 km/h (auditoria d'UX, segona
        // volta, N1b). El worker té la mateixa regla als quatre prompts (per a les apps que no s'hagin actualitzat).
        const mention = top.v >= GUST_MENTION_KMH
            ? ` — al text, cita les ratxes amb la xifra i no diguis que el vent és suau, fluix ni feble`
            : '';
        lines.push(`Ratxa màxima: ${top.v}km/h (${at(top.i)})${mention}`);
    }

    const wet = rows.map((r, i) => ({ i, v: r.precip })).filter(x => x.v >= RAIN_HOUR_MIN_MM);
    const likeliest = rows.reduce((best, r, i) => (r.prob > rows[best].prob ? i : best), 0);
    if (wet.length === 0) {
        // Model principal sec però pluja possible: amb "cap hora amb pluja" sol, Flash-Lite deia "sense precipitacions"
        // encara que la certesa fos POSSIBLE.
        const despite = rainCertainty === null ? ''
            : rows[likeliest].prob >= RAIN_MENTION_MIN_PROB ? `, però la probabilitat arriba al ${rows[likeliest].prob}% (${at(likeliest)})`
                : ', però altres models en preveuen';
        lines.push(`Pluja: cap hora amb pluja apreciable (totes < ${RAIN_HOUR_MIN_MM}mm/h)${despite}`);
    } else {
        // Arrodonit i amb "uns": la IA copiava "un total de 4.8 mm" al text, una precisió que un sol model no té.
        const totalMm = wet.reduce((s, x) => s + x.v, 0);
        const total = totalMm < 1 ? "menys d'1mm" : `uns ${Math.round(totalMm)}mm`;
        const peak = wet.reduce((a, b) => (b.v > a.v ? b : a));
        const first = wet[0].i;
        const last = wet[wet.length - 1].i;
        const notes: string[] = [];
        if (wet.length < last - first + 1) notes.push('amb pauses');
        // Sense el mot "finestra": la IA el copiava al text ("continua al final de la finestra").
        if (last === rows.length - 1) notes.push(`encara plou a l'última hora prevista, ${rows[last].hour}`);
        // La intensitat (mm/h) va PRIMER i el total etiquetat com a acumulat: amb "26mm en total" davant, Gemini el comparava
        // amb el llindar RED de "> 20 mm/h" i escalava a RED una tempesta de només 8 mm/h.
        // "al text, només la paraula": sense això la IA hi copiava "2.4 mm/h" (la xifra és per als llindars de risc).
        lines.push(`Pluja: intensitat màxima ${rainIntensityWord(peak.v)} (${round1(peak.v)}mm/h, ${at(peak.i)}; al text, només la paraula) | acumulat de totes les hores ${total} (no és una intensitat) | hores amb pluja: de ${at(first)} a ${at(last)}${notes.length ? ` (${notes.join('; ')})` : ''}`);
        // Amb la línia "Pluja" i el cel dient "Nevada", Groq escrivia "Plourà de 09:00 fins a 14:00" en plena nevada.
        const kinds = new Set(wet.map(x => rows[x.i].kind));
        if (kinds.has('neu') || kinds.has('aiguaneu')) {
            const kind = kinds.size > 1 ? `barrejada (${[...kinds].join(', ')})`
                : kinds.has('neu') ? 'NEU (digues "nevarà" o "nevada", mai "plourà")' : 'AIGUANEU (pluja i neu barrejades)';
            // Pluja en mm, neu en cm (precipKind.ts): els mm de dalt són d'aigua. Sense els cm, la IA podia escriure "una
            // nevada d'uns 4 mm" sota una llista que deia "3 cm" (revisió d'unitats del 23/11/2026).
            const snowCm = wet.reduce((sum, x) => sum + (snowfallCmForHour(rows[x.i].kind === 'neu' ? SNOW_CODE_FOR_SUMMARY : rows[x.i].kind === 'aiguaneu' ? SLEET_CODE_FOR_SUMMARY : 0, x.v) ?? 0), 0);
            const snowText = snowCm < 1 ? "menys d'1cm" : `uns ${Math.round(snowCm)}cm`;
            lines.push(`Tipus de precipitació: ${kind} | neu acumulada ${snowText} (si dius quanta neu, en cm; els mm de la línia de pluja són d'aigua)`);
        }
    }

    lines.push(`Probabilitat màxima de pluja: ${rows[likeliest].prob}%`);
    lines.push(`Certesa de la pluja: ${rainCertainty ?? "CAP (no s'espera pluja)"}`);
    const tempReliability = temperatureReliabilityLine(agreement);
    if (tempReliability) lines.push(tempReliability);
    return lines.join('\n          ');
};

/** Qualitat de l'aire de l'API d'aire d'Open-Meteo (es carrega a part de la previsió): la forma mínima que la IA en llegeix. */
export interface AiAirQualityInput {
    current?: Record<string, unknown>;
    hourly?: Record<string, unknown>;
}

/**
 * `effectiveCode`: el codi de temps que veu l'usuari a la capçalera (ja passat per la política de
 * boira i la resta de l'orquestrador). Si falta, es cau al codi brut del model.
 * `aqiData`: qualitat de l'aire. NO ve dins la previsió, així que abans la IA rebia sempre
 * "Qualitat Aire: N/D" i no podia parlar de contaminació ni de calima.
 * `effectiveCloudCover`: % efectiu de núvols d'"ara" (el que decideix el codi de cel), perquè el cel actual
 * es descrigui igual que a la capçalera ("Molt ennuvolat" dins del codi 2). Les hores de la taula el
 * calculen de la seva pròpia sèrie.
 */
export const getGeminiAnalysis = async (
    weatherData: ExtendedWeatherData,
    language: string,
    effectiveCode: number | null = null,
    aqiData: AiAirQualityInput | null = null,
    effectiveCloudCover: number | null = null,
    lightning: LightningNearby | null = null,
    // Acord entre models de les pròximes 6 hores: la insígnia que es mostra al costat del text (shortRangeAgreementRules).
    reliability: ShortRangeAgreement | null = null
): Promise<AICacheData | null> => {
    if (!GEMINI_PROXY_URL || GEMINI_PROXY_URL.includes("EL_TEU_SUBDOMINI")) {
        console.warn("⚠️ IA Desactivada: Manca configuració PROXY_URL"); 
        return null;
    }

    try {
        if (!weatherData?.current || !weatherData.hourly || !weatherData.daily) return null;

        const context = prepareContextForAI(weatherData.current, weatherData.daily, weatherData.hourly);
        if (!context) return null;

        const safeData = weatherData as unknown as LocatableData;
        const lat = safeData.latitude ?? safeData.location?.latitude ?? 0;
        const lon = safeData.longitude ?? safeData.location?.longitude ?? 0;
        const tz = safeData.timezone;
        const utcOffset = safeData.utc_offset_seconds;
        
        const isDayRaw = (weatherData.current as Record<string, unknown>).is_day;
        const isDay = typeof isDayRaw === 'number' ? isDayRaw : 1;
        const descripcioPeriole = isDay === 1 ? "DIA (Llum solar activa)" : "NIT (Fosc, sense radiació solar)";

        const modelInfo = getTacticalModelInfo(weatherData);

        const currentObj = weatherData.current as Record<string, unknown>;
        const hourlyObj = weatherData.hourly as Record<string, unknown>;

        const currentTempNum = typeof weatherData.current.temperature_2m === 'number' ? weatherData.current.temperature_2m : null;
        const currentWmoCode = typeof currentObj.weather_code === 'number' ? currentObj.weather_code : (typeof currentObj.weathercode === 'number' ? currentObj.weathercode : null);
        const currentUv = typeof currentObj.uv_index === 'number' ? currentObj.uv_index : (typeof currentObj.uv_index_max === 'number' ? currentObj.uv_index_max : null);
        const currentApparentTemp = typeof currentObj.apparent_temperature === 'number' ? currentObj.apparent_temperature : null;
        const currentHumidity = typeof currentObj.relative_humidity_2m === 'number' ? currentObj.relative_humidity_2m : (typeof currentObj.humidity === 'number' ? currentObj.humidity : null);

        // La qualitat de l'aire ve de l'API d'aire (aqiData); els camps de la previsió queden com a reserva.
        const aqiCurrentObj: Record<string, unknown> = aqiData?.current ?? {};
        const aqiHourlyObj: Record<string, unknown> = aqiData?.hourly ?? {};
        const pickNum = (...vals: unknown[]): number | null => {
            for (const v of vals) if (typeof v === 'number' && !isNaN(v)) return v;
            return null;
        };
        const currentEuAqi = pickNum(aqiCurrentObj.european_aqi, currentObj.european_aqi);
        const currentUsAqi = pickNum(aqiCurrentObj.us_aqi, currentObj.us_aqi);
        const hasEuAqi = currentEuAqi !== null || Array.isArray(aqiHourlyObj.european_aqi) || Array.isArray(hourlyObj.european_aqi);
        const aqiScale: 'EU' | 'US' = hasEuAqi ? 'EU' : 'US';
        const currentAqi = currentEuAqi ?? currentUsAqi;

        // Avís d'aerosols (pols/partícules del CAMS, vegeu utils/rules/aerosolRules.ts): només s'afegeix a la
        // telemetria quan salta. La línia diu explícitament que NO és visibilitat ni boira: amb la formulació
        // anterior ("el cel pot veure's enterbolit"), Gemini triava VISIBILITY ("BOIRA DENSA O VISIBILITAT
        // REDUÏDA") en un lloc amb HR del 12 %, perquè llavors el worker no tenia cap perill de qualitat de
        // l'aire; ara hi és (AIR_QUALITY) i la línia hi apunta. Amb els METAR, la pols només baixa la
        // visibilitat observada en el 13 % de les hores en què salta l'avís.
        const dustAdvisory = resolveDustAdvisory(aqiCurrentObj, currentHumidity, typeof currentObj.precipitation === 'number' ? currentObj.precipitation : null);
        const aerosolLine = dustAdvisory.kind === 'dust'
            ? `
          Aerosols: POLS EN SUSPENSIÓ (calima) — pols ${Math.round(dustAdvisory.dust ?? 0)} µg/m³. Mesura de qualitat de l'aire (salut), NO de visibilitat ni de boira: no en derivis boira ni visibilitat reduïda.`
            : dustAdvisory.kind === 'particles'
                ? `
          Aerosols: PARTÍCULES EN SUSPENSIÓ — PM10 ${Math.round(dustAdvisory.pm10 ?? 0)} µg/m³. Mesura de qualitat de l'aire (salut), NO de visibilitat ni de boira: no en derivis boira ni visibilitat reduïda.`
                : '';

        // Llamps observats (Meteosat-12 o, a Amèrica, les xarxes de terra de la NOAA; lightningService): l'únic senyal
        // de la telemetria que no és previsió. Es diu explícitament perquè la IA no el confongui amb el codi de
        // tempesta del model ni el posi en futur. Sense l'última frase, Gemini (2 de 2 crides, 2026-10-20) només
        // parlava de la tempesta que el model preveia a les 04:00 i ignorava la que ja hi havia a 23 km; amb ella, la
        // primera frase la cita (4 de 4, en ca/es/en/fr).
        const lightningLine = lightning
            ? `
          Llamps observats ARA (${lightning.source === 'nowcoast' ? 'xarxes de detecció a terra de la NOAA' : 'satèl·lit Meteosat-12'}, darrers 30 min): el més proper a uns ${lightning.nearestKm} km ${compassPhraseCa(lightning.bearingDeg)}, fa ${lightningMinutesAgo(lightning, Date.now())} min${lightning.intense ? ', amb activitat elèctrica intensa' : ''}. És una observació real d'ara mateix, no una previsió: ${lightning.nearestKm <= LIGHTNING_NEAR_KM
                ? 'hi ha una tempesta activa a prop. Digues-ho a la primera frase del text, en present, amb la distància i la direcció.'
                : 'hi ha una tempesta activa a la zona, encara no a sobre. Esmenta-ho al text, en present, amb la distància i la direcció.'}`
            : '';

        const currentTimeRaw = currentObj?.time;
        const currentHourStr = (typeof currentTimeRaw === 'string' || typeof currentTimeRaw === 'number')
            ? getTacticalHourStr(currentTimeRaw, tz, utcOffset)
            : getTacticalHourStr(Math.floor(Date.now() / 1000), tz, utcOffset);

        // Temperatura d'"ara" tal com la mostra la capçalera (amb la correcció d'inversió), no la crua del model.
        const latitude = resolveLatitude(weatherData);
        const currentDisplayTemp = currentTempNum !== null
            ? round1(getInversionCorrectedTemp(
                weatherData.current as unknown as StrictCurrentWeather,
                getSafeMonthFromIso(typeof currentTimeRaw === 'string' ? currentTimeRaw : undefined),
                latitude
            ))
            : null;
        // Sensació d'"ara" com la de la capçalera: amb la mateixa correcció d'inversió que la temperatura.
        const currentDisplayApparentRaw = getInversionCorrectedApparent(currentApparentTemp, currentTempNum, currentDisplayTemp);
        const currentDisplayApparent = currentDisplayApparentRaw !== null ? round1(currentDisplayApparentRaw) : null;
        const currentPrecipStr = typeof currentObj.precipitation === 'number' ? `${currentObj.precipitation}mm` : 'N/D';

        // [FIX PRECISIÓ] Finestra d'avaluació (properes ~6h) calculada ABANS de
        // consultar la cache, perquè el tallafocs determinista pugui revalidar-se
        // també en un cache hit (vegeu més avall) — abans només s'executava en
        // una resposta fresca de la IA. La cache d'IA dura fins a 60 min mentre
        // que les dades meteo es refresquen cada 15 min: sense això, un perill
        // que apareix als últims ~45 min d'una finestra de cache no activava mai
        // el tallafocs fins que la pròpia cache expirava.
        const { start: evalStartIndex, end: evalEndIndex } = computeEvalWindow(weatherData);
        // Dia d'avui a la població: va al prompt ("DIA D'AVUI") i a la clau de cache.
        const todayDate = resolveLocalToday(weatherData, evalStartIndex);

        // Certesa de la pluja de la finestra (vegeu resolveRainCertainty), amb les mateixes sèries que la taula.
        const rainCertainty = (() => {
            const precipArr = weatherData.hourly?.precipitation as (number | null)[] | undefined;
            const probArr = weatherData.hourly?.precipitation_probability as (number | null)[] | undefined;
            let maxProb = 0;
            let modelRain = false;
            for (let i = evalStartIndex; i < evalEndIndex; i++) {
                const p = probArr?.[i];
                if (typeof p === 'number' && p > maxProb) maxProb = p;
                const mm = precipArr?.[i];
                if (typeof mm === 'number' && mm >= RAIN_HOUR_MIN_MM) modelRain = true;
            }
            return resolveRainCertainty(maxProb, modelRain, reliability);
        })();

        // La resposta en cache s'ha d'haver generat per a la MATEIXA situació, no només per al mateix lloc: sense això, si
        // a les 10:00 fa sol i a les 10:40 comença a ploure, dins l'hora de cache la IA seguia dient "cel serè" (i GREEN)
        // mentre la capçalera ja mostrava pluja. Són els mateixos senyals que fan tornar a cridar el hook (useWeatherAI),
        // més la certesa de la pluja: el text no pot seguir dient "plourà" si la insígnia del costat ja diu "Pluja incerta".
        const situationKey = [
            effectiveCode ?? currentWmoCode ?? 'x',
            isMostlyCloudy(effectiveCode ?? currentWmoCode, effectiveCloudCover) ? 'mc' : 'c',
            dustAdvisory.kind ?? 'n',
            getAqiBandIndex(currentAqi, aqiScale),
            reliability ? `${reliability.level}:${reliability.cause ?? '-'}:${reliability.tempMarginC ?? '-'}` : 'none',
            rainCertainty ?? 'cap',
            lightningBand(lightning),
            // El dia local: el text diu "demà" i "dimecres", i una anàlisi d'ahir dita avui situaria el temps un dia
            // més enllà (a les 00:05, la de les 23:10 deia "demà" del dia que ja és avui).
            todayDate ?? 'x'
        ].join('-');
        const elevationKey = context.location.elevation.toString();
        const cacheKey = cacheService.generateAiKey(`${elevationKey}_${modelInfo.name}_${situationKey}`, lat, lon, language);

        try {
            const cachedData = await cacheService.get<AICacheData>(cacheKey, AI_CACHE_TTL);
            if (cachedData) {
                // Revalidem el tallafocs contra les dades ACTUALS (no les que hi
                // havia quan es va generar la resposta en cache). És un simple
                // escombratge d'arrays, barat, i és exactament el que garanteix
                // que "les dades crues sempre guanyen" també dins la finestra
                // de cache, no només en una crida fresca a la IA.
                try {
                    const deterministicEval = evaluateDeterministicRisk(weatherData, evalStartIndex, evalEndIndex, dustAdvisory.kind, lightning);
                    if (RISK_HIERARCHY[deterministicEval.risk] > RISK_HIERARCHY[cachedData.risk_level]) {
                        console.warn(`🛡️ TALLAFOCS (revalidat sobre cache): les dades actuals forcen '${deterministicEval.risk}' per '${deterministicEval.hazard}' — la cache encara deia '${cachedData.risk_level}'.`);
                        return {
                            ...cachedData,
                            risk_level: deterministicEval.risk,
                            hazard_type: deterministicEval.hazard ?? cachedData.hazard_type,
                            // El perill ha canviat: el detall desat (el de la resposta en cache) ja no l'explica.
                            risk_detail: deterministicEval.hazard ? deterministicEval.details[deterministicEval.hazard] : undefined
                        };
                    }
                } catch (evalError) {
                    console.warn("⚠️ Error revalidant el tallafocs sobre la resposta en cache:", evalError);
                }
                // El motiu dels llamps porta la distància d'ara, no la de quan es va desar (la clau només separa trams
                // de 10 km).
                if (cachedData.risk_detail?.event === 'lightning' && lightning) {
                    return { ...cachedData, risk_detail: { ...cachedData.risk_detail, value: lightning.nearestKm } };
                }
                return cachedData;
            }
        } catch (dbError) {
            console.warn("⚠️ Error llegint Cache IA:", dbError);
        }

        let finestraPrevista = "Sense dades horàries.";
        let windowSummary = '';

        // Etiqueta de cada hora de la finestra: les de l'endemà porten "demà" davant ("demà 02:00"). Abans, a les 23:00
        // la taula i el resum deien "Ratxa màxima: 65km/h (02:00)" sense cap dia.
        const rowHourLabel = (timeRaw: unknown, hourStr: string): string => {
            const date = resolveLocalDate(timeRaw, utcOffset);
            if (!todayDate || !date || date === todayDate) return hourStr;
            return `${daysBetween(todayDate, date) === 1 ? 'demà' : weekdayDateCa(date)} ${hourStr}`;
        };

        if (weatherData.hourly && Array.isArray(weatherData.hourly.time) && weatherData.hourly.time.length > 0) {
            const times = weatherData.hourly.time;
            const startIndex = evalStartIndex;
            const endIndex = evalEndIndex;

            const tableRows: string[] = [
                "| HORA | ESTAT DEL CEL | TEMP | SENSACIÓ | HUMITAT | PLUJA (PROB%) | VENT (RATXES) | UV | AQI |",
                "|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|"
            ];

            const hourlyElevation = typeof weatherData.elevation === 'number' ? weatherData.elevation : 0;
            const windowRows: WindowRow[] = [];
            const windArr = weatherData.hourly.wind_speed_10m as (number | null)[] | undefined;
            const gustsArr = weatherData.hourly.wind_gusts_10m as (number | null)[] | undefined;
            const precipArr = weatherData.hourly.precipitation as (number | null)[] | undefined;
            const probArr = weatherData.hourly.precipitation_probability as (number | null)[] | undefined;

            // Qualitat de l'aire per hores: s'alinea pel TEXT de l'hora ("2026-09-19T03:00", tots dos amb timezone
            // auto), no per índex, perquè les dues sèries no tenen per què començar a la mateixa hora.
            const aqiIndexByTime = new Map<string, number>();
            if (Array.isArray(aqiHourlyObj.time)) {
                aqiHourlyObj.time.forEach((t: unknown, j: number) => { if (typeof t === 'string') aqiIndexByTime.set(t, j); });
            }
            const aqiSeries = (aqiHourlyObj.european_aqi ?? aqiHourlyObj.us_aqi) as (number | null)[] | undefined;

            for (let i = startIndex; i < endIndex; i++) {
                const timeRaw = times[i];
                if (timeRaw === undefined || timeRaw === null) continue;

                const hourStr = rowHourLabel(timeRaw, getTacticalHourStr(timeRaw, tz, utcOffset));
                // Temperatura mostrada (amb la correcció d'inversió), arrodonida al dècim: el càlcul dona xifres llargues.
                const tempDisplay = getHourlyDisplayTemp(hourlyObj as HourlySeries, i, latitude);
                const tempNum = tempDisplay !== null ? round1(tempDisplay) : null;
                const tempStr = tempNum !== null ? tempNum : '--';
                
                const windHour = windArr?.[i];
                const windStr = typeof windHour === 'number' ? windHour : '--';
                
                const gustsHour = gustsArr?.[i];
                const gustsStr = typeof gustsHour === 'number' ? gustsHour : '--';
                
                const precipHour = precipArr?.[i];
                const precipStr = typeof precipHour === 'number' ? precipHour : 0;
                
                const probHour = probArr?.[i];
                const probStr = typeof probHour === 'number' ? probHour : 0;

                // Mateix codi que les icones de l'app (utils/hourlyWeatherCode.ts); si l'hora no té
                // temperatura real, l'orquestrador no dona codi i es cau al brut del model.
                const wmoArr = (hourlyObj.weather_code ?? hourlyObj.weathercode) as (number | null)[] | undefined;
                const wmoHour = getHourlyWeatherCode(hourlyObj, i, hourlyElevation, weatherData.hourlyComparison) ?? wmoArr?.[i] ?? null;
                const wmoDesc = getTacticalWeatherDescription(wmoHour, tempNum, getHourlyEffectiveCloudCover(hourlyObj as HourlySeries, i));

                // Sensació amb la mateixa correcció d'inversió que la columna TEMP (vegeu getInversionCorrectedApparent).
                const apparentArr = (hourlyObj.apparent_temperature) as (number | null)[] | undefined;
                const rawTempArr = hourlyObj.temperature_2m as (number | null)[] | undefined;
                const apparentHour = getInversionCorrectedApparent(apparentArr?.[i], rawTempArr?.[i], tempDisplay);
                const apparentStr = apparentHour !== null ? `${round1(apparentHour)}°C` : "--°C";

                const humArr = (hourlyObj.relative_humidity_2m ?? hourlyObj.humidity) as (number | null)[] | undefined;
                const humHour = humArr?.[i] ?? null;
                const humStr = humHour !== null ? `${humHour}%` : "--%";

                const uvArr = (hourlyObj.uv_index ?? hourlyObj.uv_index_max) as (number | null)[] | undefined;
                const uvHour = uvArr?.[i] ?? (isDay === 0 ? 0 : null);
                const uvStr = uvHour !== null ? `${uvHour}` : "N/D";

                const aqiArr = (hourlyObj.european_aqi ?? hourlyObj.us_aqi) as (number | null)[] | undefined;
                const aqiJ = typeof timeRaw === 'string' ? aqiIndexByTime.get(timeRaw) : undefined;
                const aqiHour = aqiArr?.[i] ?? (aqiJ !== undefined ? aqiSeries?.[aqiJ] : null) ?? null;
                const aqiStr = getTacticalAqiDescription(aqiHour, aqiScale);

                tableRows.push(`| ${hourStr} | ${wmoDesc} | ${tempStr}°C | ${apparentStr} | ${humStr} | ${precipStr}mm (${probStr}%) | ${windStr}km/h (${gustsStr}km/h) | ${uvStr} | ${aqiStr} |`);
                windowRows.push({
                    hour: hourStr,
                    temp: tempNum,
                    gust: typeof gustsHour === 'number' ? gustsHour : null,
                    precip: precipStr,
                    prob: probStr,
                    kind: wmoHour !== null && isSnowCode(wmoHour) ? 'neu' : wmoHour !== null && isSleetCode(wmoHour) ? 'aiguaneu' : 'pluja'
                });
            }
            finestraPrevista = tableRows.join('\n');
            windowSummary = buildWindowSummary(windowRows, rainCertainty, reliability);
        }

        // Estat del cel d'"ara": el mateix codi i el mateix % efectiu que la capçalera, i les tres capes (les del bloc current
        // o, si no hi són, les de l'hora actual, com useCurrentConditions). Abans només rebia "Majoritàriament serè (pocs
        // núvols)" amb un 43 % que era un vel de núvols alts al 100 %, i escrivia "cel tapat" al costat de "Majorment serè".
        // La instrucció va a la mateixa línia de la dada: Flash-Lite la segueix millor que una regla del prompt de sistema.
        const skyLine = (() => {
            const desc = getTacticalWeatherDescription(effectiveCode ?? currentWmoCode, currentTempNum, effectiveCloudCover);
            if (effectiveCloudCover === null) return desc;
            const layerNow = (key: string): number | null => {
                const own = currentObj[key];
                if (typeof own === 'number' && !isNaN(own)) return own;
                const arr = hourlyObj[key];
                const v = Array.isArray(arr) ? arr[evalStartIndex] : undefined;
                return typeof v === 'number' && !isNaN(v) ? v : null;
            };
            const pct = (v: number | null) => (v === null ? '--' : `${Math.round(v)} %`);
            const high = layerNow('cloud_cover_high');
            const thinHigh = high !== null && high >= 50 ? '; els núvols alts són prims i no tapen el cel' : '';
            return `${desc} · cobertura efectiva ${Math.round(effectiveCloudCover)} % (núvols baixos ${pct(layerNow('cloud_cover_low'))}, `
                + `mitjans ${pct(layerNow('cloud_cover_mid'))}, alts ${pct(high)}) — és el que mostra l'app: descriu el cel d'ara amb aquestes paraules${thinHigh}`;
        })();

        // Moment del dia d'ara i les franges, perquè les referències ("cap al vespre", "aquesta nit") quadrin amb l'hora
        // local; i el que passa més enllà de les 6 hores (fins a 48 h), perquè no digui "temps tranquil" sense esmentar
        // una tempesta l'endemà (auditoria d'UX del 16/11/2026, M1). Les instruccions van a la línia de la dada.
        const currentHourNum = Number.parseInt(currentHourStr.slice(0, 2), 10);
        const dayPartLine = Number.isFinite(currentHourNum)
            ? `; ara és ${dayPartCa(currentHourNum)} (franges locals: matinada 0-6 h, matí 6-12, migdia 12-15, tarda 15-20, vespre 20-23, nit 23-24; no diguis "cap al ${dayPartCa(currentHourNum)}" si ja ho és)`
            : '';
        const beyond = describeBeyondWindow(weatherData, evalStartIndex, evalEndIndex);
        const beyondLine = beyond
            ? `
          MÉS ENLLÀ DE LES 6 HORES (fins a 48 h; no compta per al nivell de risc d'ara): ${beyond}. Esmenta-ho en una frase curta al final del text, sense alarmar: digues cada dia pel nom ("demà", "dimecres"), sense la data, i no et deixis el dia del pic més fort.`
            : '';

        // Quin dia és avui a la població, i quin serà demà. Abans la IA només rebia l'hora ("23:15") i havia de deduir
        // a quin dia anava cada cosa (desfasament temporal del 24/11/2026).
        const todayLine = todayDate
            ? `
          DIA D'AVUI A LA ZONA: ${weekdayDateCa(todayDate)}/${todayDate.slice(0, 4)} (les hores sense dia són d'avui; demà és ${weekdayDateCa(addDays(todayDate, 1))})`
            : '';

        // Prompt descarregat d'instruccions: Només telemetria en brut per al Worker
        const prompt = `
          TELEMETRIA TÀCTICA EN TEMPS REAL - HORITZÓ 6 HORES:
${todayLine}
          HORA LOCAL ACTUAL A LA ZONA: ${currentHourStr} (${descripcioPeriole}${dayPartLine})
          Estat del Cel: ${skyLine}
          Temperatura Real: ${currentDisplayTemp !== null ? `${currentDisplayTemp}°C${shownTempNote(currentDisplayTemp)}` : 'N/D'} | Humitat Relativa: ${currentHumidity !== null ? `${currentHumidity}%` : 'N/D'}
          Confort Tèrmic: ${getTacticalComfortDescription(currentDisplayTemp, currentDisplayApparent, currentHumidity)}
          Pluja actual: ${currentPrecipStr} | Índex UV: ${currentUv !== null ? currentUv : 'N/D'} | Qualitat Aire: ${getTacticalAqiDescription(currentAqi, aqiScale)}${aerosolLine}${lightningLine}
          MODEL EN ÚS: ${modelInfo.name}${beyondLine}
${windowSummary ? `
          RESUM CALCULAT DE LES PROPERES HORES (xifres ja calculades: no les sumis ni les recalculis):
          ${windowSummary}
` : ''}
          MATRIU D'EVOLUCIÓ PREVISTA (6 HORES):
          ${finestraPrevista}
        `;

        try {
            // Per l'adreça del worker que respon (vegeu workerBase.ts: els bloquejos de LaLiga tallen api.meteotoniai.com).
            const response = await fetchWorker('', 30000, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    prompt: prompt,
                    lang: language,
                    model: 'gemini-3.5-flash-lite'
                })
            });

            if (!response.ok) {
                console.error(`❌ Error Proxy: ${response.status} ${response.statusText}`);
                Sentry.captureMessage(`Error del Worker meteoai-proxy: HTTP ${response.status}`, 'warning');
                return null; 
            }

            const data = await response.json();
            const engineUsed = typeof data?.engine === 'string' ? data.engine : 'unknown';
            const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

            if (!rawText) {
                console.error("❌ El Worker ha retornat una resposta buida o format invàlid.");
                return null;
            }
            
            try {
                // El Worker garanteix JSON, parseig directe:
                const parsed = JSON.parse(rawText.trim()) as RawLLMResponse;

                // Marcatge de motor independent de l'idioma: abans es detectava
                // l'escut d'emergència cercant text traduït dins tactical_reasoning,
                // cosa que només funcionava quan l'idioma era català.
                if (engineUsed === 'emergency') {
                    Sentry.captureMessage(`Worker fallback activat (escut d'emergència) per a l'idioma "${language}": Gemini i Groq han fallat.`, 'warning');
                } else if (engineUsed === 'groq') {
                    Sentry.addBreadcrumb({
                        category: 'ai-api',
                        message: 'Resposta servida pel fallback de Groq (Gemini ha fallat)',
                        level: 'info'
                    });
                }

                // Execució del tallafocs matemàtic fora del bucle IA
                const deterministicEval = evaluateDeterministicRisk(weatherData, evalStartIndex, evalEndIndex, dustAdvisory.kind, lightning);

                if (typeof parsed.text === 'string' && parsed.text.trim().length > 0) {
                    
                    const validRisks: TacticalRiskLevel[] = ['GREEN', 'AMBER', 'RED'];
                    const rawRisk = String(parsed.risk_level ?? 'AMBER').toUpperCase() as TacticalRiskLevel;
                    const safeRiskLevel: TacticalRiskLevel = validRisks.includes(rawRisk) ? rawRisk : 'AMBER';

                    const validHazards: TacticalHazardType[] = ['NONE', 'WIND', 'RAIN', 'THERMAL', 'HEAT', 'COLD', 'CONVECTIVE', 'VISIBILITY', 'SNOW_ICE', 'AIR_QUALITY'];
                    const rawHazard = String(parsed.hazard_type ?? 'NONE').toUpperCase() as TacticalHazardType;
                    const safeHazardType: TacticalHazardType = validHazards.includes(rawHazard) ? rawHazard : 'NONE';

                    // --- INTERVENCIÓ DE SEGURETAT TÀCTICA (TALLAFOCS) ---
                    let finalRiskLevel = safeRiskLevel;
                    let finalHazardType = safeHazardType;

                    if (RISK_HIERARCHY[deterministicEval.risk] > RISK_HIERARCHY[safeRiskLevel]) {
                        console.warn(`🛡️ TALLAFOCS DE SEGURETAT ACTIVAT: La IA ha avaluat '${safeRiskLevel}', però les dades crues forcen '${deterministicEval.risk}' a causa de '${deterministicEval.hazard}'.`);
                        finalRiskLevel = deterministicEval.risk;
                        finalHazardType = deterministicEval.hazard ?? safeHazardType;
                    } else if (safeHazardType === 'NONE' && deterministicEval.hazard !== null) {
                        finalHazardType = deterministicEval.hazard;
                    }

                    const validCategories: TacticalTipCategory[] = ['SKY', 'THERMAL', 'WIND', 'HAZARD'];
                    const rawTipsArray = Array.isArray(parsed.tips) ? parsed.tips : [];
                    
                    const safeTips: TacticalTip[] = rawTipsArray
                        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
                        .map(item => {
                            const rawCat = String(item.category ?? 'SKY').toUpperCase() as TacticalTipCategory;
                            const safeCat: TacticalTipCategory = validCategories.includes(rawCat) ? rawCat : 'SKY';
                            const safeText = typeof item.text === 'string' ? polishAiText(item.text.trim(), language) : '';
                            return { category: safeCat, text: safeText };
                        })
                        .filter(tip => tip.text.length > 0)
                        .slice(0, 2);

                    const validatedData: AICacheData = {
                        risk_level: finalRiskLevel,
                        hazard_type: finalHazardType,
                        tactical_reasoning: typeof parsed.tactical_reasoning === 'string' ? parsed.tactical_reasoning : undefined,
                        // Errors mecànics de llengua ("de 11 °C", "a 17:00", "plourà moderada"): vegeu aiTextPolish.ts.
                        text: polishAiText(parsed.text.trim(), language),
                        tips: safeTips,
                        engine: (engineUsed === 'gemini' || engineUsed === 'groq' || engineUsed === 'emergency')
                            ? engineUsed
                            : 'unknown',
                        risk_detail: matchingRiskDetail(deterministicEval, finalRiskLevel, finalHazardType)
                    };

                    // L'escut d'emergència del worker (Gemini i Groq caiguts) no és una anàlisi: si es guardés, un error
                    // de segons es quedaria enganxat una hora sencera (semàfor AMBER inclòs) encara que el servei ja
                    // s'hagués recuperat. Es mostra, però no es cacheja: la propera càrrega ho torna a provar.
                    if (validatedData.engine !== 'emergency') {
                        await cacheService.set(cacheKey, validatedData);
                    }
                    return validatedData;
                }
            } catch (parseError) {
                console.error("❌ Error crític fent JSON.parse de la resposta IA:", parseError);
                Sentry.captureException(parseError, { tags: { service: 'GeminiService', type: 'parse_error' } });
            }

            return null;

        } catch (fetchError) {
            if (fetchError instanceof Error) {
                 console.error(`❌ Error de Xarxa/Timeout amb el Worker:`, fetchError.message);
            }
            return null;
        }

    } catch (e) {
        console.error("❌ Error de Lògica General a GeminiService:", e);
        Sentry.captureException(e, { tags: { service: 'GeminiService', type: 'logic_error' } });
        return null;
    }
};