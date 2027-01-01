import { describe, it, expect, vi, afterEach } from 'vitest';

const fetchWorker = vi.fn();
vi.mock('./workerBase', () => ({ fetchWorker: (...args: unknown[]) => fetchWorker(...args) }));
const fetchWithTimeout = vi.fn();
vi.mock('../utils/networkUtils', () => ({ fetchWithTimeout: (...args: unknown[]) => fetchWithTimeout(...args) }));
const captureException = vi.fn();
vi.mock('@sentry/react', () => ({ captureException: (...args: unknown[]) => captureException(...args) }));

import { getAllOfficialAlerts, getNwsAlerts } from './alertsApi';

// L'1-1-2027, amb AEMET penjat, el proxy tornava 200 i `[]` a València i l'app no deia res, amb un avís taronja vigent.
const VALENCIA = [39.47, -0.38] as const;
const GIRONA = [41.98, 2.82] as const;

const reply = (body: unknown, { status = 200, headers = {} }: { status?: number; headers?: Record<string, string> } = {}) =>
    new Response(JSON.stringify(body), { status, headers });
const timeout = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

const WIND = {
    id: 'aemet-1', event: 'Aviso de vientos de nivel naranja', severity: 'Severe', headline: 'Litoral norte de Valencia',
    description: '', instruction: null, senderName: 'AEMET', expires: '2027-01-02T17:59:59+01:00', sourceName: 'AEMET',
    sourceUrl: 'https://www.aemet.es', textLang: 'es'
};

describe("Avisos oficials: «cap avís» i «no s'han pogut consultar» no són el mateix", () => {
    afterEach(() => { vi.clearAllMocks(); fetchWorker.mockReset(); fetchWithTimeout.mockReset(); });

    it('una llista buida de la font és «cap avís»', async () => {
        fetchWorker.mockResolvedValue(reply([]));
        expect(await getAllOfficialAlerts(...VALENCIA, 'es')).toEqual({ alerts: [], unavailable: [] });
    });

    it('la capçalera del proxy marca la font com a no consultada, sense enviar res a Sentry', async () => {
        fetchWorker.mockResolvedValue(reply([], { headers: { 'X-Alerts-Status': 'unavailable' } }));
        expect(await getAllOfficialAlerts(...VALENCIA, 'es')).toEqual({ alerts: [], unavailable: ['aemet'] });
        expect(captureException).not.toHaveBeenCalled();
    });

    it.each([
        ["l'app talla per temps", () => Promise.reject(timeout()), 0],
        ['no hi ha connexió', () => Promise.reject(new TypeError('Failed to fetch')), 1],
        ['el proxy respon 429', () => Promise.resolve(reply('Massa peticions', { status: 429 })), 1],
        ['la resposta no és una llista', () => Promise.resolve(reply({ error: 'x' })), 1]
    ])('també ho és si %s', async (_name, answer, sentryCalls) => {
        fetchWorker.mockImplementation(answer);
        expect(await getAllOfficialAlerts(...VALENCIA, 'es')).toEqual({ alerts: [], unavailable: ['aemet'] });
        expect(captureException).toHaveBeenCalledTimes(sentryCalls);
    });

    it("amb avisos, els dona i no marca res", async () => {
        fetchWorker.mockResolvedValue(reply([WIND]));
        const result = await getAllOfficialAlerts(...VALENCIA, 'es');
        expect(result.alerts.map((a) => a.event)).toEqual(['Aviso de vientos de nivel naranja']);
        expect(result.unavailable).toEqual([]);
    });

    it('a Catalunya respon Meteocat i AEMET no es demana; una fallada de França no hi amaga els avisos', async () => {
        fetchWorker.mockImplementation((path: string) => path.startsWith('/meteocat-alerts')
            ? Promise.resolve(reply([{ ...WIND, id: 'meteocat-1', event: 'Vent', textLang: 'ca' }]))
            : Promise.resolve(reply([], { headers: { 'X-Alerts-Status': 'unavailable' } })));
        const result = await getAllOfficialAlerts(...GIRONA, 'ca');
        expect(result.alerts.map((a) => a.event)).toEqual(['Vent']);
        expect(result.unavailable).toEqual(['meteofrance']);
        expect(fetchWorker.mock.calls.some(([path]) => String(path).startsWith('/aemet-alerts'))).toBe(false);
    });

    it('NWS: un 400 (fora de cobertura) és «cap avís»; un 503, no consultat', async () => {
        fetchWithTimeout.mockResolvedValueOnce(reply({}, { status: 400 }));
        expect(await getNwsAlerts(18, -75)).toEqual({ alerts: [], unavailable: false });
        fetchWithTimeout.mockResolvedValueOnce(reply({}, { status: 503 }));
        expect(await getNwsAlerts(35.2, -97.4)).toEqual({ alerts: [], unavailable: true });
    });
});
