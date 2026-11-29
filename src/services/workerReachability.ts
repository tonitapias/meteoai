// src/services/workerReachability.ts
// Sonda de xarxa per al worker de l'API (vegeu workerBase.ts). A part perquè les proves la puguin substituir sense
// sortir a internet (src/test/setup.ts).
import { fetchWithTimeout } from '../utils/networkUtils';

/**
 * Hi arriba alguna resposta d'aquesta adreça? Una petició GET sense CORS (resposta opaca): no envia Origin, el worker
 * la rebutja de seguida (403) sense gastar quota, i una resposta qualsevol ja diu que s'hi arriba. Un error de xarxa
 * (connexió tallada, IP bloquejada) o el temps esgotat diuen que no.
 */
export const isWorkerReachable = async (base: string, timeoutMs: number): Promise<boolean> => {
    try {
        await fetchWithTimeout(`${base}/`, timeoutMs, { mode: 'no-cors', cache: 'no-store', credentials: 'omit' });
        return true;
    } catch {
        return false;
    }
};
