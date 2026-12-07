// src/test/global-models-api-contract.test.ts
// Test de contracte dels quatre models globals de comparació (ECMWF, GFS, ICON i AIFS, constants/apiConfig.ts): fa la
// mateixa petició que l'app (getWeatherData) i comprova que cadascun porta previsió de debò al seu calaix.
//
// PER QUÈ: Open-Meteo respon 200 amb totes les hores buides quan un identificador de model ja no serveix. Va passar amb
// 'ecmwf_ifs04' (hourlyComparison.ecmwf sempre buit) i passa amb 'ecmwf_aifs025' (sense '_single'). Sense un dels quatre,
// la insígnia de les 6 h, la fiabilitat, el rang probable i els gràfics de comparació perden un model sense cap error.
// Si aquest test falla, mira la documentació del model a open-meteo.com/en/docs i canvia API_MODELS_LIST.
//
// Només corre al workflow diari api-health-check.yml: el CI normal exclou *api-contract.test.ts.
import { describe, it, expect, vi } from 'vitest';
import { getWeatherData } from '../services/weatherApi';
import { normalizeModelData } from '../utils/normData';
import { getBulkShearKmh } from '../utils/rules/shearRules';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';

// Sense DSN Sentry no envia res; el mock només n'evita el soroll.
vi.mock('@sentry/react', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

// Europa (best_match és ICON), Àsia (best_match és el mateix ECMWF de 9 km) i Amèrica del Nord.
const PROBE_POINTS = [
    { name: 'Barcelona', lat: 41.39, lon: 2.17 },
    { name: 'Delhi', lat: 28.61, lon: 77.21 },
    { name: 'Nova York', lat: 40.71, lon: -74.01 }
] as const;

const MODELS = ['ecmwf', 'gfs', 'icon', 'aifs'] as const;
const DAILY_MODELS = ['ecmwf', 'gfs', 'icon'] as const;

// L'app demana 8 dies (192 h): ECMWF, GFS i AIFS els omplen i ICON en dona unes 180 (12-2026). Un identificador que ja no
// serveix en dona 0; el marge baix evita un fals avís quan una passada d'ICON arriba menys lluny.
const MIN_FORECAST_HOURS = 72;
const MIN_FORECAST_DAYS = 3;
// Open-Meteo torna de tant en tant una resposta buida aïllada: només és un avís si es repeteix.
const ATTEMPTS = 3;
const RETRY_PAUSE_MS = 5000;
const TEST_TIMEOUT_MS = 150000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

interface ProbeResult {
    hours: Record<(typeof MODELS)[number], number>;
    days: Record<(typeof DAILY_MODELS)[number], number>;
    shearHours: number;
    error: string | null;
}

const summarize = (data: ExtendedWeatherData): Omit<ProbeResult, 'error'> => {
    const cmp = data.hourlyComparison;
    const hours = Object.fromEntries(MODELS.map(m => [m, (cmp?.[m] ?? []).filter(row => isNum(row.temperature_2m)).length])) as ProbeResult['hours'];
    const days = Object.fromEntries(DAILY_MODELS.map(m => {
        const max = data.dailyComparison?.[m]?.temperature_2m_max;
        return [m, Array.isArray(max) ? max.filter(isNum).length : 0];
    })) as ProbeResult['days'];
    const total = cmp?.gfs?.length ?? 0;
    let shearHours = 0;
    for (let i = 0; i < total; i++) if (getBulkShearKmh(cmp, i) !== null) shearHours++;
    return { hours, days, shearHours };
};

const complete = (r: Omit<ProbeResult, 'error'>): boolean =>
    MODELS.every(m => r.hours[m] >= MIN_FORECAST_HOURS)
    && DAILY_MODELS.every(m => r.days[m] >= MIN_FORECAST_DAYS)
    && r.shearHours >= MIN_FORECAST_HOURS;

async function probe(lat: number, lon: number): Promise<ProbeResult> {
    const empty = { hours: { ecmwf: 0, gfs: 0, icon: 0, aifs: 0 }, days: { ecmwf: 0, gfs: 0, icon: 0 }, shearHours: 0 };
    let last: ProbeResult = { ...empty, error: null };
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
            last = { ...summarize(normalizeModelData(await getWeatherData(lat, lon, 'C'))), error: null };
            if (complete(last)) return last;
        } catch (err) {
            last = { ...empty, error: err instanceof Error ? err.message : String(err) };
        }
        if (attempt < ATTEMPTS) await sleep(RETRY_PAUSE_MS);
    }
    return last;
}

describe('Models globals de comparació (Open-Meteo) Contract Check', () => {
    it.each(PROBE_POINTS)('a $name, ECMWF, GFS, ICON i AIFS donen previsió real', async ({ name, lat, lon }) => {
        const r = await probe(lat, lon);

        expect(r.error, `${name}: la petició de l'app falla (${r.error}). Amb un 400, Open-Meteo pot haver canviat el nom d'un model.`).toBeNull();
        for (const m of MODELS) {
            expect(r.hours[m], `${name}: ${m} només té ${r.hours[m]} hores amb temperatura en ${ATTEMPTS} intents. Open-Meteo pot haver retirat l'identificador: mira'n la documentació i canvia API_MODELS_LIST (constants/apiConfig.ts).`).toBeGreaterThanOrEqual(MIN_FORECAST_HOURS);
        }
        for (const m of DAILY_MODELS) {
            expect(r.days[m], `${name}: ${m} només té ${r.days[m]} dies amb màxima (la fiabilitat i el rang probable la fan servir).`).toBeGreaterThanOrEqual(MIN_FORECAST_DAYS);
        }
        expect(r.shearHours, `${name}: cap global no porta el vent a 500 hPa en prou hores (${r.shearHours}): el cisallament del modal de tempesta queda sense dades (rules/shearRules.ts).`).toBeGreaterThanOrEqual(MIN_FORECAST_HOURS);
    }, TEST_TIMEOUT_MS);
});
