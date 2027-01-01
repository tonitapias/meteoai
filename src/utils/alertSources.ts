// src/utils/alertSources.ts
// Les fonts d'avisos oficials: el nom, el web on consultar-los i de quins llocs responen. Serveix per dir «no s'han pogut
// consultar els avisos» només quan la font que falla és la del lloc: les capses de coordenades d'alertsApi.ts se solapen
// (Perpinyà és dins de la d'Espanya i de la de Catalunya; Estrasburg, dins de la d'Alemanya) i una fallada d'AEMET no diu
// res dels avisos de Perpinyà. El país es treu de la zona horària del lloc (Open-Meteo), que mar endins és la de la costa.

export type AlertSource = 'nws' | 'aemet' | 'meteocat' | 'meteofrance' | 'ipma' | 'dwd' | 'italy';

interface AlertSourceInfo {
    name: string;
    /** La pàgina oficial dels avisos vigents. */
    url: string;
    timeZones: readonly string[];
}

const SPAIN = ['Europe/Madrid', 'Atlantic/Canary', 'Africa/Ceuta'] as const;
// Els acabats en «/» són prefixos (America/Indiana/Knox...).
const USA = [
    'America/New_York', 'America/Detroit', 'America/Kentucky/', 'America/Indiana/', 'America/Chicago', 'America/Menominee',
    'America/North_Dakota/', 'America/Denver', 'America/Boise', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage',
    'America/Juneau', 'America/Sitka', 'America/Metlakatla', 'America/Yakutat', 'America/Nome', 'America/Adak',
    'Pacific/Honolulu', 'America/Puerto_Rico'
] as const;

export const ALERT_SOURCES: Record<AlertSource, AlertSourceInfo> = {
    nws: { name: 'National Weather Service', url: 'https://www.weather.gov/alerts', timeZones: USA },
    aemet: { name: 'AEMET', url: 'https://www.aemet.es/es/eltiempo/prediccion/avisos', timeZones: SPAIN },
    meteocat: { name: 'Meteocat', url: 'https://www.meteo.cat/avisos', timeZones: SPAIN },
    meteofrance: { name: 'Météo-France', url: 'https://vigilance.meteofrance.fr/fr', timeZones: ['Europe/Paris'] },
    ipma: { name: 'IPMA', url: 'https://www.ipma.pt/pt/otempo/prev-sam/', timeZones: ['Europe/Lisbon'] },
    dwd: { name: 'DWD', url: 'https://www.wettergefahren.de/', timeZones: ['Europe/Berlin', 'Europe/Busingen'] },
    italy: {
        name: 'Protezione Civile',
        url: 'https://rischi.protezionecivile.gov.it/it/meteo-idro/allertamento/',
        timeZones: ['Europe/Rome']
    }
};

/** De les fonts que no s'han pogut consultar, la que respon del lloc (per la zona horària); cap si no se sap on és. */
export const unavailableSourceForPlace = (
    unavailable: ReadonlyArray<AlertSource>,
    timeZone: string | undefined
): AlertSource | null => {
    if (!timeZone) return null;
    return unavailable.find((source) => ALERT_SOURCES[source].timeZones.some((zone) =>
        zone.endsWith('/') ? timeZone.startsWith(zone) : timeZone === zone
    )) ?? null;
};
