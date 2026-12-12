// src/services/weatherApi.test.ts
// Política de reintents davant d'Open-Meteo (vegeu fetchWithRetry): un sol intent llarg per a les peticions a
// api.open-meteo.com, reintents espaiats (3 s, 8 s) quan torna 5xx o cau la xarxa, i cap reintent amb un 4xx (429).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Sentry from '@sentry/react';
import { getWeatherData, getAirQualityData, getRegionalHDData } from './weatherApi';
import { REGIONAL_MODELS } from '../constants/regionalModels';
import {
    API_PRIMARY_MODEL, API_COMPARISON_MODELS, API_MODELS_LIST, PARAMS_CURRENT, PARAMS_HOURLY, PARAMS_DAILY, PARAMS_DAILY_COMPARISON
} from '../constants/apiConfig';

vi.mock('@sentry/react', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

const BODY = { latitude: 41.98, longitude: 2.82 };
const ok = () => new Response(JSON.stringify(BODY), { status: 200, headers: { 'Content-Type': 'application/json' } });
const status = (code: number, text = '') => new Response('{"error":true}', { status: code, statusText: text });

// Com el fetch del navegador: només acaba quan l'AbortController del temps d'espera l'avorta.
const hangUntilAborted = (_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
});

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

// Deixa córrer el rellotge fals i les promeses pendents fins a `ms`.
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

// getWeatherData fa dues peticions alhora: la del model principal i la dels models de comparació.
type Responder = (url: string, init?: RequestInit) => Promise<Response>;
const isPrimary = (url: string) => new URL(url).searchParams.get('models') === API_PRIMARY_MODEL;
const primaryCalls = () => fetchMock.mock.calls.filter(([url]) => isPrimary(url));
const comparisonCalls = () => fetchMock.mock.calls.filter(([url]) => !isPrimary(url));
/** Cada petició, a qui li toca; per defecte, la de comparació respon bé. */
const route = (primary: Responder, comparison: Responder = async () => ok()) =>
    fetchMock.mockImplementation((url, init) => (isPrimary(url) ? primary(url, init) : comparison(url, init)));
/** Respostes successives (l'última es repeteix). */
const inOrder = (...steps: Array<() => Response>): Responder => {
    let i = 0;
    return async () => steps[Math.min(i++, steps.length - 1)]();
};
const sentryContexts = () => vi.mocked(Sentry.captureException).mock.calls.map(call => (call[1] as { tags: { context: string } }).tags.context);

describe('fetchWithRetry — política de reintents', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('amb 503 reintenta als 3 s i als 8 s, i arriba la previsió', async () => {
        route(inOrder(() => status(503), () => status(503), ok));

        const result = getWeatherData(41.98, 2.82, 'C');
        await advance(0);
        expect(primaryCalls()).toHaveLength(1);

        await advance(2999);
        expect(primaryCalls()).toHaveLength(1);
        await advance(1);
        expect(primaryCalls()).toHaveLength(2);

        await advance(7999);
        expect(primaryCalls()).toHaveLength(2);
        await advance(1);
        expect(primaryCalls()).toHaveLength(3);

        await expect(result).resolves.toMatchObject(BODY);
        expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it('tres 503 seguits: falla després dels 3 intents amb l\'estat a Sentry', async () => {
        route(async () => status(503));

        const result = getWeatherData(41.98, 2.82, 'C');
        const settled = expect(result).rejects.toThrow('Server Error: 503');
        await advance(11000);
        await settled;

        expect(primaryCalls()).toHaveLength(3);
        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
        expect(vi.mocked(Sentry.captureException).mock.calls[0][1]).toMatchObject({
            tags: { type: 'network_critical', context: 'getWeatherData', http_status: '503' },
            extra: { attempts: 3 }
        });
    });

    it('un 429 (quota d\'Open-Meteo) no es reintenta', async () => {
        fetchMock.mockResolvedValue(status(429, 'Too Many Requests'));

        const result = getWeatherData(41.98, 2.82, 'C');
        const settled = expect(result).rejects.toThrow('API Error: 429 Too Many Requests');
        await advance(20000);
        await settled;

        expect(primaryCalls()).toHaveLength(1);
        expect(comparisonCalls()).toHaveLength(1);
        const primaryReport = vi.mocked(Sentry.captureException).mock.calls[sentryContexts().indexOf('getWeatherData')];
        expect(primaryReport[1]).toMatchObject({
            tags: { http_status: '429' },
            extra: { attempts: 1 }
        });
    });

    it('cap altre 4xx no es reintenta tampoc', async () => {
        fetchMock.mockResolvedValue(status(400, 'Bad Request'));

        const settled = expect(getAirQualityData(41.98, 2.82)).rejects.toThrow('API Error: 400');
        await advance(20000);
        await settled;

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('una caiguda de xarxa ("Failed to fetch") sí que es reintenta', async () => {
        let failed = false;
        route(async () => {
            if (failed) return ok();
            failed = true;
            throw new TypeError('Failed to fetch');
        });

        const result = getWeatherData(41.98, 2.82, 'C');
        await advance(3000);

        await expect(result).resolves.toMatchObject(BODY);
        expect(primaryCalls()).toHaveLength(2);
    });

    it('la petició principal espera fins a 25 s en un sol intent (no la talla als 10 s)', async () => {
        fetchMock.mockImplementation(hangUntilAborted);

        const result = getWeatherData(41.98, 2.82, 'C');
        const settled = expect(result).rejects.toMatchObject({ name: 'AbortError' });

        await advance(10000);
        expect(primaryCalls()[0][1]?.signal?.aborted).toBe(false);
        expect(comparisonCalls()[0][1]?.signal?.aborted).toBe(false);
        await advance(14999);
        expect(primaryCalls()[0][1]?.signal?.aborted).toBe(false);
        expect(comparisonCalls()[0][1]?.signal?.aborted).toBe(false);
        await advance(1);
        await settled;

        await advance(30000);
        expect(primaryCalls()).toHaveLength(1);
        expect(comparisonCalls()).toHaveLength(1);
        expect(vi.mocked(Sentry.captureException).mock.calls[sentryContexts().indexOf('getWeatherData')][1]).toMatchObject({
            tags: { type: 'network_timeout' },
            extra: { attempts: 1, is_timeout: true }
        });
    });

    it('si el servidor respon dins els 25 s, arriba la previsió', async () => {
        fetchMock.mockImplementation(() => new Promise<Response>(resolve => setTimeout(() => resolve(ok()), 14000)));

        const result = getWeatherData(41.98, 2.82, 'C');
        await advance(14000);

        await expect(result).resolves.toMatchObject(BODY);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('el model regional (mateix servidor, en cua darrere la principal) té el mateix marge de 25 s', async () => {
        fetchMock.mockImplementation(hangUntilAborted);

        const settled = expect(getRegionalHDData(41.98, 2.82, REGIONAL_MODELS[0])).rejects.toMatchObject({ name: 'AbortError' });
        await advance(24999);
        expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
        await advance(1);
        await settled;

        await advance(30000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('la qualitat de l\'aire (un altre servidor, secundària) es talla als 10 s i no es reintenta', async () => {
        fetchMock.mockImplementation(hangUntilAborted);

        const settled = expect(getAirQualityData(41.98, 2.82)).rejects.toMatchObject({ name: 'AbortError' });
        await advance(10000);
        await settled;

        await advance(30000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('getWeatherData — previsió en dues peticions (model principal i models de comparació)', () => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const HOURS = ['2026-12-12T00:00', '2026-12-12T01:00'];
    const PRIMARY = {
        latitude: 41.39, longitude: 2.17, utc_offset_seconds: 3600,
        current: { time: '2026-12-12T00:00', temperature_2m: 9 },
        hourly: { time: HOURS, temperature_2m: [9, 8] },
        daily: { time: ['2026-12-12'], temperature_2m_max: [14] }
    };
    const COMPARISON = {
        latitude: 41.39, longitude: 2.17,
        hourly: { time: HOURS, temperature_2m_gfs_global: [10, 9], temperature_2m_ecmwf_aifs025_single: [8, 7] },
        daily: { time: ['2026-12-12'], temperature_2m_max_gfs_global: [15] }
    };

    // Regla d'Open-Meteo (open-meteo.com/en/pricing): cada 10 variables d'un lloc, una consulta; els models multipliquen.
    const openMeteoCalls = (url: string): number => {
        const q = new URL(url).searchParams;
        const variables = ['current', 'hourly', 'daily'].reduce((n, k) => n + (q.get(k)?.split(',').length ?? 0), 0);
        const models = q.get('models')?.split(',').length ?? 1;
        return Math.max(1, (variables * models) / 10);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('la principal porta totes les variables del model principal; la de comparació, les horàries i tres de diàries', async () => {
        route(async () => json(PRIMARY), async () => json(COMPARISON));
        await getWeatherData(41.39, 2.17, 'C');

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const primary = new URL(primaryCalls()[0][0]).searchParams;
        const comparison = new URL(comparisonCalls()[0][0]).searchParams;

        expect(primary.get('models')).toBe('best_match');
        expect(primary.get('current')).toBe(PARAMS_CURRENT.join(','));
        expect(primary.get('hourly')).toBe(PARAMS_HOURLY.join(','));
        expect(primary.get('daily')).toBe(PARAMS_DAILY.join(','));

        expect(comparison.get('models')).toBe(API_COMPARISON_MODELS);
        expect(API_COMPARISON_MODELS.split(',')).toEqual(API_MODELS_LIST.split(',').filter(m => m !== 'best_match'));
        expect(comparison.get('current')).toBeNull();
        expect(comparison.get('hourly')).toBe(PARAMS_HOURLY.join(','));
        expect(comparison.get('daily')).toBe(PARAMS_DAILY_COMPARISON.join(','));

        // Mateix eix de temps a totes dues: mateixos dies, zona horària i unitats.
        for (const key of ['latitude', 'longitude', 'timezone', 'forecast_days', 'wind_speed_unit', 'precipitation_unit']) {
            expect(comparison.get(key)).toBe(primary.get(key));
        }
    });

    it('gasta unes 20 consultes d\'Open-Meteo per lloc, no les 35 d\'una sola petició amb tots els models', async () => {
        route(async () => json(PRIMARY), async () => json(COMPARISON));
        await getWeatherData(41.39, 2.17, 'C');

        const total = fetchMock.mock.calls.reduce((n, [url]) => n + openMeteoCalls(url), 0);
        expect(total).toBeCloseTo(7 + 12.8, 5);
    });

    it('ajunta les dues respostes: la principal tal qual i els models de comparació amb el seu sufix', async () => {
        route(async () => json(PRIMARY), async () => json(COMPARISON));
        const data = await getWeatherData(41.39, 2.17, 'C') as unknown as typeof PRIMARY & typeof COMPARISON;

        expect(data.current).toMatchObject(PRIMARY.current);
        expect(data.hourly).toMatchObject({ ...PRIMARY.hourly, ...COMPARISON.hourly });
        expect(data.daily).toMatchObject({ ...PRIMARY.daily, ...COMPARISON.daily });
    });

    it('si la de comparació falla (fins i tot després dels reintents), la previsió surt igualment sense comparar models', async () => {
        route(async () => json(PRIMARY), async () => status(503));
        const result = getWeatherData(41.39, 2.17, 'C');
        await advance(11000);

        const data = await result as unknown as Record<string, Record<string, unknown>>;
        expect(comparisonCalls()).toHaveLength(3);
        expect(data.hourly).toMatchObject(PRIMARY.hourly);
        expect(Object.keys(data.hourly).filter(k => k.includes('_gfs_') || k.includes('_ecmwf_'))).toEqual([]);
        expect(sentryContexts()).toEqual(['getWeatherData:comparison']);
    });

    it('si falla la principal, falla la càrrega encara que la de comparació hagi arribat', async () => {
        route(async () => status(400, 'Bad Request'), async () => json(COMPARISON));
        await expect(getWeatherData(41.39, 2.17, 'C')).rejects.toThrow('API Error: 400');
    });
});
