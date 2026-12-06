// src/test/regional-models-api-contract.test.ts
// Test de contracte dels models regionals d'alta resolució (constants/regionalModels.ts): fa la mateixa petició que
// l'app (getRegionalHDData) a un punt de la zona de cada model i comprova que hi ha previsió de debò.
//
// PER QUÈ: Open-Meteo pot retirar un model sense cap error. Del 04-11-2026 al 06-12-2026 `geosphere_arome_austria`
// (substituït per `geosphere_claef_austria`) responia 200 amb totes les hores buides: Àustria va anar un mes amb els
// models globals sense cap error a Sentry ni cap avís. Si aquest test falla, mira la documentació del model a
// open-meteo.com/en/docs i canvia l'`apiModelId` (o el rectangle) a constants/regionalModels.ts.
//
// Només corre al workflow diari api-health-check.yml: el CI normal exclou *api-contract.test.ts.
import { describe, it, expect, vi } from 'vitest';
import { REGIONAL_MODELS, selectRegionalModel, type RegionalModel } from '../constants/regionalModels';
import { getRegionalHDData } from '../services/weatherApi';

// Sense DSN Sentry no envia res; el mock només n'evita el soroll.
vi.mock('@sentry/react', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

// Un punt de la zona de cada model. El tipus obliga a afegir-n'hi un quan s'afegeix un model al registre.
const PROBE_POINTS: Record<RegionalModel['id'], { name: string; lat: number; lon: number }> = {
    UKMO: { name: 'Londres', lat: 51.51, lon: -0.13 },
    METEOSWISS: { name: 'Zuric', lat: 47.37, lon: 8.54 },
    KNMI: { name: 'Amsterdam', lat: 52.37, lon: 4.90 },
    ITALIA: { name: 'Roma', lat: 41.90, lon: 12.50 },
    CHMI: { name: 'Praga', lat: 50.08, lon: 14.44 },
    GEOSPHERE_AT: { name: 'Viena', lat: 48.21, lon: 16.37 },
    METNO: { name: 'Oslo', lat: 59.91, lon: 10.75 },
    DMI: { name: 'Reykjavík', lat: 64.15, lon: -21.94 },
    AROME_HD: { name: 'Barcelona', lat: 41.39, lon: 2.17 },
    ICON_D2: { name: 'Berlín', lat: 52.52, lon: 13.40 },
    ALADIN_CE: { name: 'Varsòvia', lat: 52.23, lon: 21.01 },
    HRDPS: { name: 'Toronto', lat: 43.65, lon: -79.38 },
    HRRR: { name: 'Denver', lat: 39.74, lon: -104.99 },
    JMA: { name: 'Tòquio', lat: 35.68, lon: 139.69 }
};

// Com a mínim un dia sencer de previsió real (els models en donen de 60 a 140 hores).
const MIN_FORECAST_HOURS = 24;
// Open-Meteo torna de tant en tant una resposta buida aïllada per a qualsevol model: només és un avís si es repeteix.
const ATTEMPTS = 3;
const RETRY_PAUSE_MS = 5000;
const TEST_TIMEOUT_MS = 150000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const countValid = (values: ReadonlyArray<number | null> | undefined): number =>
    (values ?? []).filter((v) => typeof v === 'number' && !Number.isNaN(v)).length;

interface ProbeResult {
    hours: number;
    hasCurrent: boolean;
    error: string | null;
}

async function probe(model: RegionalModel): Promise<ProbeResult> {
    const { lat, lon } = PROBE_POINTS[model.id];
    let last: ProbeResult = { hours: 0, hasCurrent: false, error: null };
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
            const data = await getRegionalHDData(lat, lon, model);
            last = {
                hours: countValid(data.hourly?.temperature_2m),
                hasCurrent: typeof data.current?.temperature_2m === 'number',
                error: null
            };
            if (last.hours >= MIN_FORECAST_HOURS && last.hasCurrent) return last;
        } catch (err) {
            last = { hours: 0, hasCurrent: false, error: err instanceof Error ? err.message : String(err) };
        }
        if (attempt < ATTEMPTS) await sleep(RETRY_PAUSE_MS);
    }
    return last;
}

describe("Models regionals d'alta resolució (Open-Meteo) Contract Check", () => {
    it('cada punt de prova cau a la zona del seu model', () => {
        for (const model of REGIONAL_MODELS) {
            const { name, lat, lon } = PROBE_POINTS[model.id];
            expect(selectRegionalModel(lat, lon)?.id, `${name} hauria de triar ${model.label}`).toBe(model.id);
        }
    });

    it.each(REGIONAL_MODELS)('$label ($apiModelId) dona previsió real', async (model) => {
        const where = `${model.label} (${model.apiModelId}) a ${PROBE_POINTS[model.id].name}`;
        const result = await probe(model);

        expect(result.error, `${where}: la petició de l'app falla (${result.error}). Amb un 400, Open-Meteo pot haver canviat el nom del model o retallat el domini.`).toBeNull();
        expect(result.hours, `${where}: només ${result.hours} hores amb temperatura en ${ATTEMPTS} intents. Open-Meteo pot haver retirat el model: mira'n la documentació i canvia l'apiModelId a constants/regionalModels.ts.`).toBeGreaterThanOrEqual(MIN_FORECAST_HOURS);
        expect(result.hasCurrent, `${where}: sense temperatura d'«ara» (bloc current)`).toBe(true);
    }, TEST_TIMEOUT_MS);
});
