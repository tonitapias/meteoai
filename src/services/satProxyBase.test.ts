// src/services/satProxyBase.test.ts
// sat.meteotoniai.com surt per les mateixes IP de Cloudflare que l'API, i els partits de LaLiga també el bloquegen
// (29/11/2026: amb dades mòbils, ni llamps ni capes de satèl·lit). Les crides passen per workers.dev.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isWorkerReachable } from './workerReachability';
import {
    fetchSatProxy, getSatProxyBase, resetSatProxyBase, satProxyBase,
    SAT_PROXY_FALLBACK_URL, SAT_PROXY_PRIMARY_URL,
} from './satProxyBase';

const probe = vi.mocked(isWorkerReachable);
const reachable = (map: Record<string, boolean>) => probe.mockImplementation(async (base: string) => map[base] ?? false);

describe("satProxyBase — l'adreça del worker de satèl·lit", () => {
    beforeEach(() => {
        resetSatProxyBase();
        probe.mockReset();
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        probe.mockImplementation(async () => true);
        resetSatProxyBase();
    });

    it('és la de producció, amb el mateix worker a workers.dev de reserva', () => {
        expect(SAT_PROXY_PRIMARY_URL).toBe('https://sat.meteotoniai.com');
        expect(SAT_PROXY_FALLBACK_URL).toBe('https://meteo-sat-proxy.tonitapias.workers.dev');
    });

    it('si la principal respon, la principal', async () => {
        reachable({ [SAT_PROXY_PRIMARY_URL]: true, [SAT_PROXY_FALLBACK_URL]: true });
        expect(await getSatProxyBase()).toBe(SAT_PROXY_PRIMARY_URL);
        expect(satProxyBase()).toBe(SAT_PROXY_PRIMARY_URL);
    });

    it('durant un bloqueig, les crides i les URL de les tessel·les van a workers.dev', async () => {
        reachable({ [SAT_PROXY_FALLBACK_URL]: true });
        const fetchMock = vi.fn(async (_url: string) => new Response('{"latest":1795968600,"cadence":300,"source":"caps"}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const res = await fetchSatProxy('/lightning/latest', 5000);
        expect(res.status).toBe(200);
        expect(fetchMock.mock.calls[0][0]).toBe(`${SAT_PROXY_FALLBACK_URL}/lightning/latest`);
        expect(satProxyBase()).toBe(SAT_PROXY_FALLBACK_URL);
    });
});
