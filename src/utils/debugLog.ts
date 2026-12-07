// src/utils/debugLog.ts
// Registre d'incidències del panell de depuració (components/DebugPanel.tsx): una còpia LOCAL, en memòria, del que l'app
// ja passa a Sentry. Els esdeveniments (captureException, captureMessage, errors no capturats) arriben per un processador
// d'esdeveniments, i els avisos i errors de consola, les peticions fallides i les molles d'avís (com el temps esgotat del
// model regional, que no és cap esdeveniment) per beforeBreadcrumb, ja netejades per telemetryPrivacy. Vegeu main.tsx.
//
// No envia res ni canvia res del que s'envia. Res d'aquí no pot llançar: un filtre de Sentry que llança fa que
// l'esdeveniment surti sense netejar (vegeu telemetryPrivacy.ts), així que tot va dins de try/catch.

export type IncidentLevel = 'error' | 'warning';

export interface DebugIncident {
    /** Quan ha passat (ms epoch) la darrera vegada. */
    at: number;
    level: IncidentLevel;
    /** D'on ve: el servei de l'etiqueta de Sentry, la categoria de la molla (console, fetch...). */
    source: string;
    message: string;
    /** Vegades seguides que s'ha repetit (es compten en lloc de repetir la línia). */
    count: number;
}

export const MAX_INCIDENTS = 20;
const MAX_MESSAGE_LENGTH = 160;
/** La mateixa incidència dins d'aquest marge suma una vegada a la línia anterior. */
const REPEAT_WINDOW_MS = 60_000;

let incidents: ReadonlyArray<DebugIncident> = [];
const listeners = new Set<() => void>();

export const getIncidents = (): ReadonlyArray<DebugIncident> => incidents;

export const subscribeIncidents = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const clearIncidents = (): void => {
    incidents = [];
    listeners.forEach((listener) => { try { listener(); } catch { /* el panell no pot fer caure res */ } });
};

export const recordIncident = (level: IncidentLevel, source: string, message: string, now: number = Date.now()): void => {
    try {
        const text = message.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_LENGTH);
        if (!text) return;
        const last = incidents[0];
        if (last && last.source === source && last.message === text && now - last.at < REPEAT_WINDOW_MS) {
            incidents = [{ ...last, at: now, count: last.count + 1 }, ...incidents.slice(1)];
        } else {
            incidents = [{ at: now, level, source, message: text, count: 1 }, ...incidents].slice(0, MAX_INCIDENTS);
        }
        listeners.forEach((listener) => { try { listener(); } catch { /* idem */ } });
    } catch {
        /* mai no ha de fer caure res */
    }
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;

const levelOf = (raw: unknown): IncidentLevel | null =>
    raw === 'error' || raw === 'fatal' ? 'error' : raw === 'warning' ? 'warning' : null;

/** "https://api.open-meteo.com/v1/forecast?latitude=…" → "api.open-meteo.com/v1/forecast" (sense la consulta). */
const shortUrl = (url: unknown): string => {
    if (typeof url !== 'string') return '';
    try {
        const parsed = new URL(url, 'https://local.invalid');
        return parsed.host === 'local.invalid' ? parsed.pathname : `${parsed.host}${parsed.pathname}`;
    } catch {
        return url.split('?')[0];
    }
};

/** Esdeveniment de Sentry (error o missatge) que l'app envia. Els d'informació i les transaccions no hi van. */
export const recordSentryEvent = (event: unknown): void => {
    try {
        const e = asRecord(event);
        if (!e || e.type === 'transaction' || e.type === 'replay_event') return;
        // Sense nivell, un esdeveniment d'excepció és un error.
        const level = levelOf(e.level ?? 'error');
        if (!level) return;
        const tags = asRecord(e.tags) ?? {};
        const source = [tags.service, tags.source, tags.type].filter((t) => typeof t === 'string' && t).join(' · ') || 'sentry';
        const exception = asRecord(e.exception);
        const first = Array.isArray(exception?.values) ? asRecord(exception.values[0]) : null;
        const message = first
            ? [first.type, first.value].filter((t) => typeof t === 'string' && t).join(': ')
            : typeof e.message === 'string' ? e.message : '';
        recordIncident(level, source, message);
    } catch {
        /* idem */
    }
};

/** Molla de Sentry: només les d'avís o d'error (consola, peticions fallides, el temps esgotat del model regional...). */
export const recordSentryBreadcrumb = (breadcrumb: unknown): void => {
    try {
        const b = asRecord(breadcrumb);
        const level = levelOf(b?.level);
        if (!b || !level) return;
        const category = typeof b.category === 'string' ? b.category : 'breadcrumb';
        const data = asRecord(b.data) ?? {};
        let message = typeof b.message === 'string' ? b.message : '';
        if (category === 'fetch' || category === 'xhr') {
            const status = typeof data.status_code === 'number' ? `HTTP ${data.status_code}` : 'network error';
            message = `${typeof data.method === 'string' ? data.method : 'GET'} ${shortUrl(data.url)} · ${status}`;
        }
        recordIncident(level, category, message);
    } catch {
        /* idem */
    }
};
