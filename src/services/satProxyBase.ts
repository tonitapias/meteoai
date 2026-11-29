// src/services/satProxyBase.ts
// L'adreça del worker de satèl·lit (meteo-sat-proxy): els llamps a prop (lightningService), les franges més noves de
// les capes del radar (useHdTimeline), les tessel·les de satèl·lit, llamps i NASA del mapa i els discos del visor
// orbital. sat.meteotoniai.com surt per les mateixes IP que l'API i els partits de LaLiga també el bloquegen; la
// reserva és el mateix worker a workers.dev (vegeu workerBase.ts).
//
// Les tessel·les del mapa no passen per fetchSatProxy: les fonts es creen amb satProxyBase() i, si la tria canvia,
// el radar les reapunta (onSatProxyBaseChange + retargetTileSources) i avisa amb recheckSatProxy() quan una
// tessel·la falla per xarxa.
import { SAT_PROXY_HOST } from '../utils/radarPhysics';
import { createWorkerAddress } from './workerBase';

export const SAT_PROXY_PRIMARY_URL = SAT_PROXY_HOST;
export const SAT_PROXY_FALLBACK_URL = 'https://meteo-sat-proxy.tonitapias.workers.dev';
// Amb un worker de `wrangler dev` (VITE_SAT_PROXY_HOST), no n'hi ha.
const satProxy = createWorkerAddress(SAT_PROXY_PRIMARY_URL, SAT_PROXY_FALLBACK_URL, SAT_PROXY_PRIMARY_URL === 'https://sat.meteotoniai.com');

export const getSatProxyBase = satProxy.getBase;
/** L'adreça per a les URL que no passen per fetch (tessel·les, <img>), sense esperar la sonda. */
export const satProxyBase = satProxy.currentBase;
export const fetchSatProxy = satProxy.fetch;
export const recheckSatProxy = satProxy.recheck;
export const onSatProxyBaseChange = satProxy.onChange;
/** Només per a les proves. */
export const resetSatProxyBase = satProxy.reset;
