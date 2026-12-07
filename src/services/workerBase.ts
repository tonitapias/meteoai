// src/services/workerBase.ts
// L'adreça dels workers de l'app: el de l'API (meteoai-proxy: la IA, els avisos oficials i els extrems del planeta)
// i el de satèl·lit (meteo-sat-proxy, a satProxyBase.ts: llamps i capes de satèl·lit del radar).
//
// Durant els partits de LaLiga, els operadors espanyols (Movistar, MásOrange, Vodafone, DIGI) bloquegen IP compartides
// de Cloudflare per ordre judicial, i api.meteotoniai.com i sat.meteotoniai.com hi surten (188.114.96.5 i 188.114.97.5):
// el 29/11/2026, amb dades mòbils, l'app no hi arribava de 13:40 en endavant i la IA, els avisos, els extrems i els
// llamps no carregaven. Els mateixos workers responen a workers.dev, que surt per unes altres IP de Cloudflare; si la
// principal no respon i aquesta sí, les crides hi passen durant una estona.
import { GEMINI_PROXY_URL } from '../constants/aiConfig';
import { fetchWithTimeout } from '../utils/networkUtils';
import { isWorkerReachable } from './workerReachability';

// Prou per a una connexió nova amb poca cobertura; un bloqueig que deixa la connexió penjada no fa esperar més.
export const WORKER_PROBE_TIMEOUT_MS = 3000;
// Quant dura la tria: els bloquejos duren tot el partit, i en acabar es torna a provar la principal.
export const WORKER_CHOICE_TTL_MS = 10 * 60 * 1000;
// recheck(): una tria més nova que això no es torna a fer (les tessel·les d'un mapa fallen a dotzenes alhora).
export const WORKER_RECHECK_MIN_MS = 30 * 1000;

export interface WorkerAddress {
    /** L'adreça que cal fer servir ara: la principal, si s'hi arriba; si no, la de reserva, si s'hi arriba. */
    getBase: () => Promise<string>;
    /** L'última adreça triada, sense esperar cap sonda (la principal fins que una sonda digui el contrari). */
    currentBase: () => string;
    /**
     * Una crida al worker (path amb la barra inicial, o '' per a l'anàlisi de la IA). Si falla per xarxa o temps
     * esgotat, la tria es torna a fer a la crida següent: un bloqueig pot començar amb l'app oberta. Si la fallada és
     * immediata (connexió refusada o tallada), es torna a provar de seguida per l'altra adreça, si la sonda la dona
     * per bona.
     */
    fetch: (path: string, timeoutMs: number, init?: RequestInit) => Promise<Response>;
    /**
     * Una petició que no passa per `fetch` (una tessel·la del mapa) ha fallat per xarxa: es torna a triar ara, si la
     * tria té més de WORKER_RECHECK_MIN_MS i no n'hi ha cap en curs.
     */
    recheck: () => void;
    /** Avisa quan la tria canvia d'adreça (de, a); torna la funció per deixar d'escoltar. */
    onChange: (listener: (from: string, to: string) => void) => () => void;
    /** Només per a les proves: oblida la tria (els qui escolten continuen escoltant). */
    reset: () => void;
}

/** `hasFallback`: la reserva és el mateix worker de producció; amb un worker propi per provar en local, no n'hi ha. */
export const createWorkerAddress = (primary: string, fallback: string, hasFallback: boolean): WorkerAddress => {
    let choice: { base: string; at: number } | null = null;
    let probing: Promise<string> | null = null;
    // L'adreça de la darrera tria (la que fan servir les fonts del mapa), encara que s'hagi oblidat després d'un error.
    let current = primary;
    const listeners = new Set<(from: string, to: string) => void>();

    const decide = (base: string) => {
        choice = { base, at: Date.now() };
        if (base === current) return;
        const from = current;
        current = base;
        listeners.forEach((listener) => {
            try { listener(from, base); } catch (error) { console.warn('[workerBase] Avís de canvi d\'adreça:', error); }
        });
    };

    const getBase = (): Promise<string> => {
        if (!hasFallback) return Promise.resolve(primary);
        if (choice && Date.now() - choice.at < WORKER_CHOICE_TTL_MS) return Promise.resolve(choice.base);
        if (!probing) {
            probing = (async () => {
                let base = primary;
                if (!(await isWorkerReachable(primary, WORKER_PROBE_TIMEOUT_MS))
                    && await isWorkerReachable(fallback, WORKER_PROBE_TIMEOUT_MS)) {
                    base = fallback;
                }
                decide(base);
                return base;
            })().finally(() => { probing = null; });
        }
        return probing;
    };

    const fetchFrom = async (path: string, timeoutMs: number, init?: RequestInit): Promise<Response> => {
        const base = await getBase();
        try {
            return await fetchWithTimeout(`${base}${path}`, timeoutMs, init);
        } catch (error) {
            if (choice?.base === base) choice = null;
            if (error instanceof TypeError) {
                const next = await getBase();
                if (next !== base) return fetchWithTimeout(`${next}${path}`, timeoutMs, init);
            }
            throw error;
        }
    };

    const recheck = (): void => {
        if (!hasFallback || probing) return;
        if (choice && Date.now() - choice.at < WORKER_RECHECK_MIN_MS) return;
        choice = null;
        void getBase();
    };

    return {
        getBase,
        currentBase: () => current,
        fetch: fetchFrom,
        recheck,
        onChange: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        reset: () => {
            choice = null;
            probing = null;
            current = primary;
        },
    };
};

// --- Worker de l'API ---
export const WORKER_PRIMARY_URL = GEMINI_PROXY_URL;
export const WORKER_FALLBACK_URL = 'https://meteoai-proxy.tonitapias.workers.dev';
const apiWorker = createWorkerAddress(WORKER_PRIMARY_URL, WORKER_FALLBACK_URL, WORKER_PRIMARY_URL === 'https://api.meteotoniai.com');

export const getWorkerBase = apiWorker.getBase;
export const fetchWorker = apiWorker.fetch;
/** L'última adreça triada i l'avís quan canvia: el panell de depuració mostra si s'està fent servir la de reserva. */
export const currentWorkerBase = apiWorker.currentBase;
export const onWorkerBaseChange = apiWorker.onChange;
/** Només per a les proves. */
export const resetWorkerBase = apiWorker.reset;
