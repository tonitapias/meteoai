// src/services/workerBase.ts
// L'adreça del worker de l'API (meteoai-proxy): la IA, els avisos oficials i els extrems del planeta.
//
// Durant els partits de LaLiga, els operadors espanyols (Movistar, MásOrange, Vodafone, DIGI) bloquegen IP compartides
// de Cloudflare per ordre judicial, i api.meteotoniai.com hi surt (188.114.96.5 i 188.114.97.5): el 29/11/2026, amb
// dades mòbils, l'app no hi arribava de 13:40 en endavant i la IA, els avisos i els extrems no carregaven. El mateix
// worker respon a workers.dev, que surt per unes altres IP de Cloudflare; si la principal no respon i aquesta sí, les
// crides hi passen durant una estona.
import { GEMINI_PROXY_URL } from '../constants/aiConfig';
import { fetchWithTimeout } from '../utils/networkUtils';
import { isWorkerReachable } from './workerReachability';

export const WORKER_PRIMARY_URL = GEMINI_PROXY_URL;
export const WORKER_FALLBACK_URL = 'https://meteoai-proxy.tonitapias.workers.dev';
// La reserva és el mateix worker de producció: amb un worker propi per provar en local (VITE_PROXY_URL), no n'hi ha.
const HAS_FALLBACK = WORKER_PRIMARY_URL === 'https://api.meteotoniai.com';
// Prou per a una connexió nova amb poca cobertura; un bloqueig que deixa la connexió penjada no fa esperar més.
export const WORKER_PROBE_TIMEOUT_MS = 3000;
// Quant dura la tria: els bloquejos duren tot el partit, i en acabar es torna a provar la principal.
export const WORKER_CHOICE_TTL_MS = 10 * 60 * 1000;

let choice: { base: string; at: number } | null = null;
let probing: Promise<string> | null = null;

/** L'adreça que cal fer servir ara: la principal, si s'hi arriba; si no, la de reserva, si s'hi arriba. */
export const getWorkerBase = (): Promise<string> => {
    if (!HAS_FALLBACK) return Promise.resolve(WORKER_PRIMARY_URL);
    if (choice && Date.now() - choice.at < WORKER_CHOICE_TTL_MS) return Promise.resolve(choice.base);
    if (!probing) {
        probing = (async () => {
            let base = WORKER_PRIMARY_URL;
            if (!(await isWorkerReachable(WORKER_PRIMARY_URL, WORKER_PROBE_TIMEOUT_MS))
                && await isWorkerReachable(WORKER_FALLBACK_URL, WORKER_PROBE_TIMEOUT_MS)) {
                base = WORKER_FALLBACK_URL;
            }
            choice = { base, at: Date.now() };
            return base;
        })().finally(() => { probing = null; });
    }
    return probing;
};

/**
 * Una crida al worker (path amb la barra inicial, o '' per a l'anàlisi de la IA). Si falla per xarxa o temps esgotat,
 * la tria es torna a fer a la crida següent: un bloqueig pot començar amb l'app oberta. Si la fallada és immediata
 * (connexió refusada o tallada), es torna a provar de seguida per l'altra adreça, si la sonda la dona per bona.
 */
export const fetchWorker = async (path: string, timeoutMs: number, init?: RequestInit): Promise<Response> => {
    const base = await getWorkerBase();
    try {
        return await fetchWithTimeout(`${base}${path}`, timeoutMs, init);
    } catch (error) {
        if (choice?.base === base) choice = null;
        if (error instanceof TypeError) {
            const next = await getWorkerBase();
            if (next !== base) return fetchWithTimeout(`${next}${path}`, timeoutMs, init);
        }
        throw error;
    }
};

/** Només per a les proves. */
export const resetWorkerBase = (): void => {
    choice = null;
    probing = null;
};
