// src/services/workerBase.test.ts
// Durant els partits de LaLiga, els operadors espanyols bloquegen IP de Cloudflare i api.meteotoniai.com no respon
// (29/11/2026: amb dades mòbils, ni la IA, ni els avisos, ni els extrems). Les crides passen per workers.dev.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isWorkerReachable } from './workerReachability';
import {
    createWorkerAddress, fetchWorker, getWorkerBase, resetWorkerBase,
    WORKER_FALLBACK_URL, WORKER_PRIMARY_URL, WORKER_CHOICE_TTL_MS, WORKER_PROBE_TIMEOUT_MS, WORKER_RECHECK_MIN_MS,
} from './workerBase';

// src/test/setup.ts la substitueix (sempre true); aquí es controla prova a prova.
const probe = vi.mocked(isWorkerReachable);
const reachable = (map: Record<string, boolean>) => probe.mockImplementation(async (base: string) => map[base] ?? false);

describe("workerBase — l'adreça del worker", () => {
    beforeEach(() => {
        resetWorkerBase();
        probe.mockReset();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("és la de producció", () => {
        expect(WORKER_PRIMARY_URL).toBe('https://api.meteotoniai.com');
        expect(WORKER_FALLBACK_URL).toBe('https://meteoai-proxy.tonitapias.workers.dev');
    });

    it('si la principal respon, la principal (i la sonda no es repeteix a cada crida)', async () => {
        reachable({ [WORKER_PRIMARY_URL]: true, [WORKER_FALLBACK_URL]: true });
        expect(await getWorkerBase()).toBe(WORKER_PRIMARY_URL);
        expect(await getWorkerBase()).toBe(WORKER_PRIMARY_URL);
        expect(probe).toHaveBeenCalledTimes(1);
        expect(probe).toHaveBeenCalledWith(WORKER_PRIMARY_URL, WORKER_PROBE_TIMEOUT_MS);
    });

    it('si la principal no respon (bloqueig) i workers.dev sí, workers.dev', async () => {
        reachable({ [WORKER_PRIMARY_URL]: false, [WORKER_FALLBACK_URL]: true });
        expect(await getWorkerBase()).toBe(WORKER_FALLBACK_URL);
    });

    it('si no respon cap (sense connexió), la principal, com abans', async () => {
        reachable({});
        expect(await getWorkerBase()).toBe(WORKER_PRIMARY_URL);
    });

    it('les crides que arriben alhora comparteixen una sola sonda', async () => {
        reachable({ [WORKER_PRIMARY_URL]: false, [WORKER_FALLBACK_URL]: true });
        const bases = await Promise.all([getWorkerBase(), getWorkerBase(), getWorkerBase()]);
        expect(bases).toEqual([WORKER_FALLBACK_URL, WORKER_FALLBACK_URL, WORKER_FALLBACK_URL]);
        expect(probe).toHaveBeenCalledTimes(2);
    });

    it('passats 10 minuts es torna a provar la principal (el partit ja ha acabat)', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-29T14:00:00Z'));
        reachable({ [WORKER_PRIMARY_URL]: false, [WORKER_FALLBACK_URL]: true });
        expect(await getWorkerBase()).toBe(WORKER_FALLBACK_URL);

        reachable({ [WORKER_PRIMARY_URL]: true, [WORKER_FALLBACK_URL]: true });
        vi.setSystemTime(new Date(Date.now() + WORKER_CHOICE_TTL_MS - 1000));
        expect(await getWorkerBase()).toBe(WORKER_FALLBACK_URL);
        vi.setSystemTime(new Date(Date.now() + 2000));
        expect(await getWorkerBase()).toBe(WORKER_PRIMARY_URL);
    });
});

describe('workerBase — fetchWorker', () => {
    beforeEach(() => {
        resetWorkerBase();
        probe.mockReset();
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it("crida l'adreça triada amb la ruta", async () => {
        reachable({ [WORKER_PRIMARY_URL]: false, [WORKER_FALLBACK_URL]: true });
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('[]', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const res = await fetchWorker('/meteocat-alerts?lat=41.9&lon=2.8', 6000);
        expect(res.status).toBe(200);
        expect(fetchMock.mock.calls[0][0]).toBe(`${WORKER_FALLBACK_URL}/meteocat-alerts?lat=41.9&lon=2.8`);
    });

    it("l'anàlisi de la IA (ruta buida) va a l'arrel, amb el cos de la petició", async () => {
        reachable({ [WORKER_PRIMARY_URL]: true });
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        await fetchWorker('', 30000, { method: 'POST', body: '{"prompt":"x"}' });
        expect(fetchMock.mock.calls[0][0]).toBe(WORKER_PRIMARY_URL);
        expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"prompt":"x"}' });
    });

    it("si el bloqueig comença amb l'app oberta (connexió tallada), es torna a provar de seguida per workers.dev", async () => {
        reachable({ [WORKER_PRIMARY_URL]: true, [WORKER_FALLBACK_URL]: true });
        expect(await getWorkerBase()).toBe(WORKER_PRIMARY_URL);

        reachable({ [WORKER_PRIMARY_URL]: false, [WORKER_FALLBACK_URL]: true });
        const fetchMock = vi.fn(async (url: string) => {
            if (url.startsWith(WORKER_PRIMARY_URL)) throw new TypeError('Failed to fetch');
            return new Response('{"ok":true}', { status: 200 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const res = await fetchWorker('', 30000, { method: 'POST', body: '{}' });
        expect(await res.json()).toEqual({ ok: true });
        expect(fetchMock.mock.calls.map(c => c[0])).toEqual([WORKER_PRIMARY_URL, WORKER_FALLBACK_URL]);
        // I les crides següents ja hi van directament.
        expect(await getWorkerBase()).toBe(WORKER_FALLBACK_URL);
    });

    it("una resposta d'error del worker (429, 500) no canvia d'adreça: el worker hi és", async () => {
        reachable({ [WORKER_PRIMARY_URL]: true, [WORKER_FALLBACK_URL]: true });
        const fetchMock = vi.fn(async () => new Response('Massa peticions', { status: 429 }));
        vi.stubGlobal('fetch', fetchMock);
        const res = await fetchWorker('/planet-extremes', 8000);
        expect(res.status).toBe(429);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(probe).toHaveBeenCalledTimes(1);
    });

    it('un temps esgotat no es repeteix (el temps ja és gastat), però la crida següent torna a triar', async () => {
        reachable({ [WORKER_PRIMARY_URL]: true, [WORKER_FALLBACK_URL]: true });
        const abort = new DOMException('The operation was aborted.', 'AbortError');
        const fetchMock = vi.fn(async () => { throw abort; });
        vi.stubGlobal('fetch', fetchMock);
        await expect(fetchWorker('/meteofrance-alerts', 6000)).rejects.toBe(abort);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        reachable({ [WORKER_PRIMARY_URL]: false, [WORKER_FALLBACK_URL]: true });
        expect(await getWorkerBase()).toBe(WORKER_FALLBACK_URL);
    });

    it("si cap adreça respon, l'error arriba a qui crida (el resum local de la IA, els avisos buits)", async () => {
        reachable({});
        const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
        vi.stubGlobal('fetch', fetchMock);
        await expect(fetchWorker('', 30000, { method: 'POST' })).rejects.toBeInstanceOf(TypeError);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('createWorkerAddress — currentBase, onChange i recheck (el worker de satèl·lit)', () => {
    const PRIMARY = 'https://sat.example.com';
    const FALLBACK = 'https://sat-proxy.example.workers.dev';
    beforeEach(() => { probe.mockReset(); });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("currentBase: la principal fins que una sonda tria la reserva, i la tria es manté encara que s'oblidi", async () => {
        const address = createWorkerAddress(PRIMARY, FALLBACK, true);
        expect(address.currentBase()).toBe(PRIMARY);
        reachable({ [FALLBACK]: true });
        expect(await address.getBase()).toBe(FALLBACK);
        expect(address.currentBase()).toBe(FALLBACK);

        // Un temps esgotat per la reserva oblida la tria, però les fonts del mapa continuen on eren fins a la sonda següent.
        vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
        await expect(address.fetch('/lightning/latest', 3000)).rejects.toBeInstanceOf(DOMException);
        expect(address.currentBase()).toBe(FALLBACK);
    });

    it("onChange avisa quan canvia d'adreça (de, a), no quan la sonda confirma la mateixa", async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-29T14:00:00Z'));
        const address = createWorkerAddress(PRIMARY, FALLBACK, true);
        const changes: string[][] = [];
        const off = address.onChange((from, to) => changes.push([from, to]));

        reachable({ [PRIMARY]: true, [FALLBACK]: true });
        await address.getBase();
        expect(changes).toEqual([]);

        reachable({ [FALLBACK]: true });
        vi.setSystemTime(new Date(Date.now() + WORKER_CHOICE_TTL_MS + 1000));
        await address.getBase();
        expect(changes).toEqual([[PRIMARY, FALLBACK]]);

        // S'acaba el partit: torna a la principal.
        reachable({ [PRIMARY]: true, [FALLBACK]: true });
        vi.setSystemTime(new Date(Date.now() + WORKER_CHOICE_TTL_MS + 1000));
        await address.getBase();
        expect(changes).toEqual([[PRIMARY, FALLBACK], [FALLBACK, PRIMARY]]);

        off();
        reachable({ [FALLBACK]: true });
        vi.setSystemTime(new Date(Date.now() + WORKER_CHOICE_TTL_MS + 1000));
        await address.getBase();
        expect(changes).toHaveLength(2);
    });

    it("recheck (una tessel·la que no arriba): torna a triar, però com a molt un cop cada 30 s i mai dues sondes alhora", async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-29T14:00:00Z'));
        const address = createWorkerAddress(PRIMARY, FALLBACK, true);
        reachable({ [PRIMARY]: true, [FALLBACK]: true });
        await address.getBase();
        expect(probe).toHaveBeenCalledTimes(1);

        // Comença el bloqueig: les tessel·les fallen a dotzenes alhora.
        reachable({ [FALLBACK]: true });
        address.recheck();
        address.recheck();
        expect(probe).toHaveBeenCalledTimes(1);

        vi.setSystemTime(new Date(Date.now() + WORKER_RECHECK_MIN_MS + 1000));
        const changed = new Promise<string>((resolve) => { address.onChange((_from, to) => resolve(to)); });
        address.recheck();
        address.recheck();
        expect(await changed).toBe(FALLBACK);
        expect(probe.mock.calls.map((c) => c[0])).toEqual([PRIMARY, PRIMARY, FALLBACK]);
        expect(await address.getBase()).toBe(FALLBACK);
    });

    it("després d'una crida fallida (tria oblidada), recheck torna a provar de seguida", async () => {
        const address = createWorkerAddress(PRIMARY, FALLBACK, true);
        reachable({ [PRIMARY]: true, [FALLBACK]: true });
        vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
        await expect(address.fetch('/hd/meteosat/latest', 3000)).rejects.toBeInstanceOf(DOMException);
        expect(probe).toHaveBeenCalledTimes(1);

        reachable({ [FALLBACK]: true });
        address.recheck();
        expect(await address.getBase()).toBe(FALLBACK);
        expect(probe).toHaveBeenCalledTimes(3);
    });

    it('sense reserva (un worker de prova en local), ni sonda ni canvis', async () => {
        const address = createWorkerAddress('http://localhost:8787', FALLBACK, false);
        address.recheck();
        expect(await address.getBase()).toBe('http://localhost:8787');
        expect(address.currentBase()).toBe('http://localhost:8787');
        expect(probe).not.toHaveBeenCalled();
    });

    it("cada worker fa la seva tria: un bloqueig de l'un no canvia l'adreça de l'altre", async () => {
        resetWorkerBase();
        reachable({ [WORKER_PRIMARY_URL]: true, [FALLBACK]: true });
        const sat = createWorkerAddress(PRIMARY, FALLBACK, true);
        expect(await sat.getBase()).toBe(FALLBACK);
        expect(await getWorkerBase()).toBe(WORKER_PRIMARY_URL);
    });
});

describe('workerReachability — la sonda', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('una resposta opaca (sense CORS, sense Origin) ja vol dir que hi arriba; un error de xarxa, que no', async () => {
        const { isWorkerReachable: realProbe } = await vi.importActual<typeof import('./workerReachability')>('./workerReachability');
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        expect(await realProbe(WORKER_PRIMARY_URL, 3000)).toBe(true);
        expect(fetchMock.mock.calls[0][0]).toBe(`${WORKER_PRIMARY_URL}/`);
        expect(fetchMock.mock.calls[0][1]).toMatchObject({ mode: 'no-cors', cache: 'no-store', credentials: 'omit' });

        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        expect(await realProbe(WORKER_PRIMARY_URL, 3000)).toBe(false);
    });
});
