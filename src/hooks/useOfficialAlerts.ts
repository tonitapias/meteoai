// src/hooks/useOfficialAlerts.ts
import { useState, useEffect } from 'react';
import { getAllOfficialAlerts, type OfficialAlert, type OfficialAlertsResult } from '../services/alertsApi';
import { unavailableSourceForPlace, type AlertSource } from '../utils/alertSources';
import type { Language } from '../translations';

// La franja d'avisos (Ara) i el detall del dia demanen els mateixos avisos: es comparteix la mateixa consulta durant uns
// minuts en lloc de tornar a cridar les 7 fonts (i la traducció) cada vegada que s'obre un dia.
const CACHE_TTL_MS = 5 * 60_000;
// Una consulta que no ha arribat a alguna font es dona per bona menys estona, i es repeteix mentre la font del lloc no
// respongui: si no, «no s'han pogut consultar» es quedaria a la pantalla amb la font ja recuperada.
const UNAVAILABLE_TTL_MS = 60_000;
export const ALERTS_RETRY_MS = 2 * 60_000;

interface CacheEntry {
    at: number;
    ttl: number;
    promise: Promise<OfficialAlertsResult>;
}
const cache = new Map<string, CacheEntry>();

const fetchShared = (lat: number, lon: number, lang: Language): Promise<OfficialAlertsResult> => {
    const key = `${lat.toFixed(3)},${lon.toFixed(3)},${lang}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return hit.promise;
    const entry: CacheEntry = { at: Date.now(), ttl: CACHE_TTL_MS, promise: getAllOfficialAlerts(lat, lon, lang) };
    cache.set(key, entry);
    entry.promise.then(
        (result) => { if (result.unavailable.length > 0) entry.ttl = UNAVAILABLE_TTL_MS; },
        () => { cache.delete(key); }
    );
    return entry.promise;
};

/** Només per als tests. */
export const clearOfficialAlertsCache = () => cache.clear();

interface OfficialAlertsState {
    alerts: OfficialAlert[];
    /** La font oficial del lloc, si no s'ha pogut consultar: llavors una llista buida no vol dir que no hi hagi avisos. */
    unavailableSource: AlertSource | null;
}

const NONE: OfficialAlertsResult = { alerts: [], unavailable: [] };

/** `timeZone`, la del lloc: diu quina font en respon (utils/alertSources.ts). Sense, `unavailableSource` és sempre null. */
export function useOfficialAlerts(
    lat: number | undefined,
    lon: number | undefined,
    lang: Language,
    timeZone?: string
): OfficialAlertsState {
    const [state, setState] = useState<OfficialAlertsResult>(NONE);

    useEffect(() => {
        if (typeof lat !== 'number' || typeof lon !== 'number') return;

        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        const load = async () => {
            try {
                const result = await fetchShared(lat, lon, lang);
                if (cancelled) return;
                setState(result);
                if (unavailableSourceForPlace(result.unavailable, timeZone)) timer = setTimeout(load, ALERTS_RETRY_MS);
            } catch {
                // getAllOfficialAlerts ja és fail-open per font; un error aquí deixa la llista com era.
            }
        };
        timer = setTimeout(load, 500);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [lat, lon, lang, timeZone]);

    // Es calcula amb la zona horària d'ara: mentre es carrega un lloc nou, la font que fallava al d'abans no hi surt.
    return { alerts: state.alerts, unavailableSource: unavailableSourceForPlace(state.unavailable, timeZone) };
}
