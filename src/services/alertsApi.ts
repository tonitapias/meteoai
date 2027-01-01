// src/services/alertsApi.ts
import * as Sentry from "@sentry/react";
import { fetchWithTimeout } from "../utils/networkUtils";
import { SENTRY_TAGS } from "../constants/errorConstants";
import { fetchWorker } from "./workerBase";
import type { AlertSource } from "../utils/alertSources";
import type { Language } from "../translations";

// Fonts actives: NWS (EUA, sense clau, JSON directe), AEMET (Espanya, via
// el proxy: OpenData amb clau i, si falla, el fitxer públic del seu web),
// Météo-França (via el proxy, sense clau: mirall públic Opendatasoft + l'API
// geogràfica oficial del govern francès), Meteocat (Catalunya, via el proxy —
// cal clau de la Generalitat), IPMA (Portugal, via el proxy, sense clau: JSON
// obert amb la seva pròpia referència geogràfica), DWD (Alemanya, via el proxy,
// sense clau: el GeoServer oficial i, si falla, Bright Sky, que serveix les
// dades obertes de DWD) i Protezione Civile (Itàlia, via el proxy, sense clau:
// TopoJSON oficial de 156 zones d'avís, publicat diàriament al GitHub del
// Dipartimento).
const NWS_ALERTS_URL = "https://api.weather.gov/alerts/active";
const TRANSLATE_PROXY_PATH = "/translate-alert";
const TIMEOUT_MS = 6000;
const TRANSLATE_TIMEOUT_MS = 10000;

// Capsa aproximada dels EUA (contigus + Alaska + Hawaii + Puerto Rico):
// evita la crida (i el 400 "out of bounds" a la consola, encara que inofensiu
// — vegeu getOfficialAlerts) per a la resta del món. Deliberadament generosa
// als límits per no amagar mai una alerta real; Guam/Samoa Americana (a
// l'altra banda de la línia de data, longitud positiva) queden fora, mateix
// criteri que els territoris d'ultramar exclosos a les capses de França i
// Portugal més avall.
const isWithinUsaBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 15 && lat <= 72 && lon >= -180 && lon <= -64);

// Capsa aproximada d'Espanya (península + Balears + Canàries + Ceuta/Melilla):
// evita cridar el proxy (i gastar quota d'AEMET) per a la resta del món.
const isWithinSpainBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 27 && lat <= 44 && lon >= -19 && lon <= 5);

// Capsa aproximada de la França metropolitana + Còrsega. Els territoris
// d'ultramar (Guadalupe, Reunió...) també tenen vigilància de Météo-França
// però queden fora d'aquesta capsa — pendents si mai calen.
const isWithinFranceBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 41 && lat <= 51.5 && lon >= -5.5 && lon <= 9.7);

// Capsa aproximada de Catalunya. Dins d'aquesta capsa, Meteocat substitueix
// AEMET (mai els dos alhora): és la font regional més precisa i evita
// mostrar el mateix fenomen duplicat amb dues redaccions diferents — ho hem
// vist en viu (pluja a Barcelona: taronja a AEMET i groc a Meteocat, alhora).
const isWithinCataloniaBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 40.5 && lat <= 42.9 && lon >= 0.1 && lon <= 3.4);

// Capsa de Portugal continental. Madeira i Açores (molt disperses
// geogràficament) queden pendents — vegeu la mateixa nota al Worker.
const isWithinPortugalBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 36.8 && lat <= 42.2 && lon >= -9.6 && lon <= -6.1);

// Capsa aproximada d'Alemanya.
const isWithinGermanyBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 47.2 && lat <= 55.1 && lon >= 5.8 && lon <= 15.1);

// Capsa aproximada d'Itàlia (península + Sicília + Sardenya).
const isWithinItalyBoundingBox = (lat: number, lon: number): boolean =>
    (lat >= 35.4 && lat <= 47.1 && lon >= 6.6 && lon <= 18.6);

export type AlertSeverity = 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';

export interface OfficialAlert {
    id: string;
    event: string;
    severity: AlertSeverity;
    headline: string;
    description: string;
    instruction: string | null;
    senderName: string;
    expires: string | null;
    sourceName: string;
    sourceUrl: string;
    // Idioma real del text (font nativa): NWS sempre 'en', AEMET 'es'/'en',
    // Météo-França sempre 'fr', Meteocat sempre 'ca', IPMA sempre 'pt', DWD
    // sempre 'de', Protezione Civile sempre 'it'. Cap font cobreix els 4
    // idiomes de l'app — es tradueix el que calgui a getAllOfficialAlerts.
    textLang: 'es' | 'en' | 'fr' | 'ca' | 'pt' | 'de' | 'it';
    // Només Meteocat, de moment (el proxy els treu de les franges de 6 h de la comarca del punt):
    /** Inici del tram que afecta el lloc (ISO). Sense, la franja només diu fins quan és vàlid. */
    onset?: string | null;
    /** Comarca de l'avís ("Gironès"). */
    areaName?: string | null;
    /** Grau de perill de la font (Meteocat 1-6). */
    dangerLevel?: number | null;
    /** Llindar oficial tal qual ("Ratxa màxima > 72 km/h (20 m/s)"). */
    threshold?: string | null;
}

// Què ha respost una font. `unavailable`: no s'ha pogut consultar, i llavors una
// llista buida no vol dir que no hi hagi cap avís.
export interface SourceAlerts {
    alerts: OfficialAlert[];
    unavailable: boolean;
}

export interface OfficialAlertsResult {
    alerts: OfficialAlert[];
    /** Les fonts que no s'han pogut consultar. */
    unavailable: AlertSource[];
}

const NO_ALERTS: SourceAlerts = { alerts: [], unavailable: false };
const UNAVAILABLE: SourceAlerts = { alerts: [], unavailable: true };

// El proxy respon 200 i una llista buida també quan la font oficial no li
// contesta; la diferència va en aquesta capçalera (meteoai-proxy,
// alertsUnavailable).
const ALERTS_STATUS_HEADER = 'X-Alerts-Status';

const optionalString = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

const SEVERITY_ORDER: Record<AlertSeverity, number> = {
    Extreme: 0, Severe: 1, Moderate: 2, Minor: 3, Unknown: 4
};

const parseFeature = (feature: unknown): OfficialAlert | null => {
    const props = (feature as Record<string, unknown>)?.properties as Record<string, unknown> | undefined;
    if (!props || typeof props.event !== 'string' || typeof props.headline !== 'string') return null;

    const severity = (typeof props.severity === 'string' && props.severity in SEVERITY_ORDER)
        ? props.severity as AlertSeverity
        : 'Unknown';

    return {
        id: typeof props.id === 'string' ? props.id : String(props['@id'] ?? `${props.event}-${props.headline}`),
        event: props.event,
        severity,
        headline: props.headline,
        description: typeof props.description === 'string' ? props.description : '',
        instruction: typeof props.instruction === 'string' ? props.instruction : null,
        senderName: typeof props.senderName === 'string' ? props.senderName : 'National Weather Service',
        expires: typeof props.expires === 'string' ? props.expires : null,
        sourceName: 'National Weather Service (NOAA)',
        sourceUrl: 'https://alerts.weather.gov',
        textLang: 'en'
    };
};

const bySeverity = (a: OfficialAlert, b: OfficialAlert): number => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];

// Un temps esgotat és habitual (poca cobertura) i no va a Sentry; la resta sí.
const reportAlertsError = (err: unknown, source: AlertSource, lat: number, lon: number): void => {
    if (err instanceof Error && err.name === 'AbortError') return;
    Sentry.captureException(err instanceof Error ? err : new Error(String(err)), {
        tags: { service: SENTRY_TAGS.SERVICE_ALERTS_API, source },
        extra: { lat, lon }
    });
};

// Mai llança: l'absència d'alertes, o de cobertura en aquest punt del planeta,
// no és un error de l'aplicació. Si no s'ha pogut consultar, `unavailable`.
export const getNwsAlerts = async (lat: number, lon: number): Promise<SourceAlerts> => {
    if (!isWithinUsaBoundingBox(lat, lon)) return NO_ALERTS;

    const url = `${NWS_ALERTS_URL}?point=${lat.toFixed(4)},${lon.toFixed(4)}`;

    try {
        const response = await fetchWithTimeout(url, TIMEOUT_MS);

        // Per si la capsa deixa passar un punt just fora de la cobertura real
        // (territoris no coberts dins la mateixa capsa, p.ex.): la pròpia API
        // respon 400 "out of bounds". No és un error, és l'esperat.
        if (response.status === 400) return NO_ALERTS;
        if (!response.ok) throw new Error(`NWS Alerts API Error: ${response.status}`);

        const data: unknown = await response.json();
        const features = (data as Record<string, unknown> | null)?.features;
        if (!Array.isArray(features)) throw new Error("NWS Alerts API: la resposta no porta 'features'");

        return {
            alerts: features.map(parseFeature).filter((a): a is OfficialAlert => a !== null).sort(bySeverity),
            unavailable: false
        };

    } catch (err: unknown) {
        reportAlertsError(err, 'nws', lat, lon);
        return UNAVAILABLE;
    }
};

// AEMET, Meteocat, Météo-França, IPMA, DWD i Protezione Civile ja venen
// pre-parsades i filtrades pel proxy (Worker): la resposta té la mateixa
// forma que OfficialAlert, no cal cap mapeig complet aquí — compartit per
// totes les fonts basades en proxy.
const parseProxyAlertResponse = (data: unknown[]): OfficialAlert[] =>
    data
        .filter((item): item is Record<string, unknown> =>
            !!item && typeof item === 'object' &&
            typeof (item as Record<string, unknown>).event === 'string' &&
            typeof (item as Record<string, unknown>).headline === 'string'
        )
        .map((item): OfficialAlert => {
            // [FIX] A diferència de parseFeature (NWS), aquí es confiava cegament
            // en `severity` del Worker via cast de tipus, sense comprovar-ne el
            // valor en temps d'execució. Un `severity` fora de SEVERITY_ORDER
            // trenca el comparador d'ordenació (resta amb `undefined`) i fa que
            // `severity === 'Extreme' || 'Severe'` a OfficialAlertBanner avaluï
            // fals — una alerta genuïnament greu perdria l'estil d'urgència en
            // silenci. Degradem a 'Unknown' en lloc d'assumir que el Worker
            // sempre envia un dels 5 valors vàlids.
            const severity = (typeof item.severity === 'string' && item.severity in SEVERITY_ORDER)
                ? item.severity as AlertSeverity
                : 'Unknown';

            // Els camps opcionals, validats igual: una data que no es pot llegir no ha de pintar "Invalid Date".
            const onset = optionalString(item.onset);
            return {
                ...(item as unknown as OfficialAlert),
                severity,
                onset: onset !== null && Number.isFinite(Date.parse(onset)) ? onset : null,
                areaName: optionalString(item.areaName),
                dangerLevel: typeof item.dangerLevel === 'number' && Number.isFinite(item.dangerLevel) ? item.dangerLevel : null,
                threshold: optionalString(item.threshold),
            };
        });

// El proxy ja fa tot el filtratge geogràfic (municipi, comarca, departament,
// zona o polígon segons la font). Cada font dona el text en la seva llengua;
// només AEMET en té dues (es/en) i per això rep `lang`.
type ProxySource = Exclude<AlertSource, 'nws'>;

const PROXY_SOURCES: Record<ProxySource, { path: string; label: string; covers: (lat: number, lon: number) => boolean }> = {
    aemet: { path: '/aemet-alerts', label: 'AEMET', covers: isWithinSpainBoundingBox },
    meteocat: { path: '/meteocat-alerts', label: 'Meteocat', covers: isWithinCataloniaBoundingBox },
    meteofrance: { path: '/meteofrance-alerts', label: 'Météo-France', covers: isWithinFranceBoundingBox },
    ipma: { path: '/ipma-alerts', label: 'IPMA', covers: isWithinPortugalBoundingBox },
    dwd: { path: '/dwd-alerts', label: 'DWD', covers: isWithinGermanyBoundingBox },
    italy: { path: '/italy-alerts', label: 'Italy', covers: isWithinItalyBoundingBox }
};

export const getProxyAlerts = async (source: ProxySource, lat: number, lon: number, lang: Language): Promise<SourceAlerts> => {
    const { path, label, covers } = PROXY_SOURCES[source];
    if (!covers(lat, lon)) return NO_ALERTS;

    const langParam = source === 'aemet' ? `&lang=${lang}` : '';
    const url = `${path}?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}${langParam}`;

    try {
        const response = await fetchWorker(url, TIMEOUT_MS);
        if (!response.ok) throw new Error(`${label} Proxy Error: ${response.status}`);
        if (response.headers.get(ALERTS_STATUS_HEADER) === 'unavailable') return UNAVAILABLE;

        const data: unknown = await response.json();
        if (!Array.isArray(data)) throw new Error(`${label} Proxy Error: la resposta no és una llista`);
        return { alerts: parseProxyAlertResponse(data).sort(bySeverity), unavailable: false };

    } catch (err: unknown) {
        reportAlertsError(err, source, lat, lon);
        return UNAVAILABLE;
    }
};

// Tradueix els 4 camps de text d'una alerta amb el mateix motor IA (Gemini/Groq)
// que l'anàlisi tàctica, via el proxy (mai clau exposada al client). Cachejat
// per alerta+idioma al worker, així que el cost real només el paga el primer
// usuari que demana aquesta combinació. Fail-open: si falla, retorna l'alerta
// original sense traduir (mai trenca el banner per un error de traducció).
const translateAlert = async (alert: OfficialAlert, targetLang: Language): Promise<OfficialAlert> => {
    try {
        const response = await fetchWorker(TRANSLATE_PROXY_PATH, TRANSLATE_TIMEOUT_MS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: alert.id,
                targetLang,
                event: alert.event,
                headline: alert.headline,
                description: alert.description,
                instruction: alert.instruction
            })
        });
        if (!response.ok) throw new Error(`Translate Proxy Error: ${response.status}`);

        const translated: unknown = await response.json();
        if (!translated || typeof translated !== 'object') return alert;

        const t = translated as Record<string, unknown>;
        return {
            ...alert,
            event: typeof t.event === 'string' ? t.event : alert.event,
            headline: typeof t.headline === 'string' ? t.headline : alert.headline,
            description: typeof t.description === 'string' ? t.description : alert.description,
            instruction: typeof t.instruction === 'string' ? t.instruction : (t.instruction === null ? null : alert.instruction)
        };
    } catch {
        return alert;
    }
};

// Punt d'entrada únic per a la UI: consulta totes les fonts rellevants per a
// la ubicació (en paral·lel), les fusiona per severitat, i tradueix les que
// no tinguin text natiu en l'idioma demanat. Cada font ja es filtra sola per
// geografia (totes, NWS inclosa, es descarten abans de trucar si la ubicació
// cau fora de la seva capsa), així que en general és segur cridar-les totes
// — EXCEPTE AEMET dins de Catalunya, on Meteocat el substitueix expressament
// per evitar el mateix avís duplicat amb dues fonts.
export const getAllOfficialAlerts = async (lat: number, lon: number, lang: Language): Promise<OfficialAlertsResult> => {
    const regional: ProxySource = isWithinCataloniaBoundingBox(lat, lon) ? 'meteocat' : 'aemet';
    const proxySources: ProxySource[] = [regional, 'meteofrance', 'ipma', 'dwd', 'italy'];

    const results: Array<SourceAlerts & { source: AlertSource }> = await Promise.all([
        ...proxySources.map(async (source) => ({ source, ...await getProxyAlerts(source, lat, lon, lang) })),
        getNwsAlerts(lat, lon).then((result) => ({ source: 'nws' as const, ...result }))
    ]);

    const merged = results.flatMap((r) => r.alerts).sort(bySeverity);

    return {
        alerts: await Promise.all(merged.map((alert) =>
            alert.textLang === lang ? alert : translateAlert(alert, lang)
        )),
        unavailable: results.filter((r) => r.unavailable).map((r) => r.source)
    };
};
