// src/utils/consensusMath.ts
// Regla de neu compartida de «Què hi veu l'HD» (ConsensusWidget i els seus detalls). La resta d'aquest fitxer (la
// comparació de l'hora d'ara amb el best_match i l'avís de canvi brusc en 3 h) va desaparèixer el 03/12/2026: ara la
// comparació és utils/hdDivergence.ts.

/**
 * «Què hi veu l'HD» parla de neu (cm) en lloc de pluja (mm) amb fred: el regional o el global més fred a 2 °C o menys. Els
 * models regionals no publiquen la neu, així que els mm d'aigua es passen a cm amb la mateixa relació que la resta de
 * l'app (precipKind.ts, 7 cm = 10 mm): la comparació continua sent justa.
 */
export const CONSENSUS_SNOW_MAX_TEMP = 2;

export const isConsensusSnowRisk = (localTemp: number | null | undefined, globalTemp: number | null | undefined): boolean =>
  (typeof localTemp === 'number' && !Number.isNaN(localTemp) && localTemp <= CONSENSUS_SNOW_MAX_TEMP) ||
  (typeof globalTemp === 'number' && !Number.isNaN(globalTemp) && globalTemp <= CONSENSUS_SNOW_MAX_TEMP);
