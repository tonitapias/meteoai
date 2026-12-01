import { WEATHER_THRESHOLDS } from '../../constants/weatherConfig';

const { SNOW, PRECIPITATION } = WEATHER_THRESHOLDS;

/**
 * Determina si les condicions tèrmiques permeten neu/aiguaneu: temperatura
 * de superfície prou baixa, o cota de gel prou a prop de la superfície.
 * Font única d'aquest criteri — l'usen tant determineSnowCode (per decidir
 * si transforma un codi de pluja en neu) com applyThermalLock a
 * weatherLogic.ts (per NO esborrar el codi de neu que aquesta funció acaba
 * de produir; abans usava un llindar propi de temp<=0 que desfeia sempre
 * la franja d'aiguaneu 0–4°C que aquesta funció construeix més avall).
 */
export const isSnowPossible = (temp: number, freezingLevel: number, elevation: number): boolean => {
    const freezingDist = freezingLevel - elevation;
    return temp <= SNOW.TEMP_SNOW || (temp <= SNOW.TEMP_MIX && freezingDist < SNOW.FREEZING_BUFFER);
};

/** Plugim (56, 57) o pluja (66, 67) engelants: precipitació líquida que gela en tocar terra. */
export const isFreezingPrecipCode = (code: number): boolean =>
    code === 56 || code === 57 || code === 66 || code === 67;

/** Aiguaneu: pluja i neu barrejades (68 feble, 69 moderat o fort). WMO 4677; Open-Meteo no el publica, el deriva l'app. */
export const isSleetCode = (code: number): boolean => code === 68 || code === 69;

/** Neu: nevada (71-75), neu granulada (77) i ruixats de neu (85-86). */
export const isSnowCode = (code: number): boolean => (code >= 71 && code <= 77) || code === 85 || code === 86;

/**
 * Filtre de plausibilitat per a un codi de neu o de gel BRUT del model (el que fa saltar l'avís "Neu, gebrada o gel").
 * Deliberadament ampli (la doctrina és "millor un avís de més"): només descarta el que és físicament impossible.
 * Cas real (San Francisco, 20-11-2026): Open-Meteo va servir un 71 (neu) amb 10 °C, la cota de gel a 1630 m i 0 cm
 * de neu; la icona ja el desfeia, però l'avís deia "Neu prevista cap a les 07:00".
 * - Neu (71-77, 85-86): val si el model hi posa neu (snowfall > 0), si fa <= TEMP_MIX (4 °C) o si la cota de gel és
 *   a menys de FREEZING_BUFFER per sobre del terra.
 * - Gel (56/57/66/67): val si fa <= TEMP_MIX (la cota de gel no ajuda: la pluja gelant ve d'una capa càlida en altura).
 * Sense temperatura no podem jutjar: el codi es manté.
 */
export const isRawWinterCodePlausible = (
    code: number,
    temp: number | null | undefined,
    freezingLevel: number | null | undefined,
    elevation: number,
    snowfall: number | null | undefined
): boolean => {
    if (typeof temp !== 'number' || !Number.isFinite(temp)) return true;
    if (temp <= SNOW.TEMP_MIX) return true;
    if (isFreezingPrecipCode(code)) return false;
    if (!isSnowCode(code)) return true;
    if (typeof snowfall === 'number' && snowfall > 0) return true;
    return typeof freezingLevel === 'number' && freezingLevel - elevation < SNOW.FREEZING_BUFFER;
};

/** Determina si la pluja s'ha de convertir en neu (o aiguaneu) per temperatura */
export const determineSnowCode = (
    code: number,
    temp: number,
    freezingLevel: number,
    elevation: number,
    precipAmount: number
): number => {
    if (!isSnowPossible(temp, freezingLevel, elevation)) return code;

    // Pluja/plugim engelant: el model ja ha diagnosticat que cau líquida sobre una superfície
    // per sota de 0 °C (cal una capa càlida en altura que fongui la neu, cosa que ni la
    // temperatura de superfície ni la cota de gel poden revelar). És un fenomen DIFERENT de la
    // neu i més perillós (gel transparent a la carretera), així que no el convertim: només
    // es conserva quan la superfície està realment a <= TEMP_SNOW; per sobre, la franja
    // d'aiguaneu continua tractant-se com fins ara.
    if (isFreezingPrecipCode(code) && temp <= SNOW.TEMP_SNOW) return code;

    const isRainCode = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95);

    if (isRainCode || precipAmount > 0) {
        const heavy = code === 65 || code === 82 || code === 67 || code >= 95 || precipAmount > PRECIPITATION.MODERATE;
        const moderate = code === 63 || code === 81 || code === 55 || code === 57 || precipAmount >= PRECIPITATION.LIGHT;

        // Franja d'aiguaneu: per sobre de TEMP_SNOW (neu segura) la neu només és possible perquè la cota
        // de gel és prop del terra (isSnowPossible). Si la isoterma 0 °C és SOBRE el terra (0 <= dist <
        // FREEZING_BUFFER), la neu travessa una capa càlida i es fon en part abans d'arribar-hi: no és
        // neu, és pluja i neu barrejades. Abans es pintava com a "Nevada", una promesa massa forta.
        // Si la isoterma és sota el terra la columna és freda i, malgrat el T2m, continua sent neu.
        if (temp > SNOW.TEMP_SNOW && freezingLevel - elevation >= 0) return heavy || moderate ? 69 : 68;

        if (heavy) return 75;
        if (moderate) return 73;
        return 71;
    }
    
    if (isSnowCode(code)) return code;
    
    return code;
};

/**
 * [FIX PRECISIÓ] Càlcul de la cota de neu (altitud on la pluja passa a neu) a
 * partir del nivell de congelació. Abans hi havia tres còpies independents
 * d'aquesta mateixa fórmula (useDayDetailData.ts, useChartData.ts,
 * weatherMappers.ts): dues amb el número màgic 300 fix, una amb la constant
 * SNOW.FREEZING_BUFFER. Es consolida aquí perquè un canvi futur del buffer
 * només calgui fer-lo un cop.
 * NOTA: no aplica el cap de visualització (MAX_DISPLAY_SNOW_LEVEL) — això és
 * una decisió de presentació (veure snowLevelText a useDayDetailData.ts), no
 * del càlcul físic en si.
 */
export const calculateSnowLevel = (freezingLevel: unknown): number | null => {
    if (typeof freezingLevel !== 'number' || isNaN(freezingLevel)) return null;
    return Math.max(0, freezingLevel - SNOW.FREEZING_BUFFER);
};

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * La isoterma 0 °C del model és negativa: ICON l'extrapola per sota del nivell del mar quan tota la columna és sota
 * 0 °C (-250 m a Kíev, a 169 m, el 30-11-2026; -1.280 m a Fairbanks); GFS hi posa 0 m. Una altitud negativa no és cap
 * lloc on faci 0 °C: es mostra "< 0 m" (glaça a qualsevol altitud), no la xifra. Una isoterma positiva però per sota del
 * lloc sí que es mostra (100 m a Kíev): és real per a les zones més baixes del voltant, i a la muntanya és la dada útil.
 */
export const isFreezingLevelBelowSeaLevel = (freezingLevel: unknown): boolean =>
    isFiniteNumber(freezingLevel) && freezingLevel < 0;

/**
 * Inversió amb capa càlida en altura: a terra glaça (temperatura a 2 m <= 0 °C) però la isoterma del model és prou
 * amunt perquè la cota (isoterma − FREEZING_BUFFER) quedi per SOBRE del lloc. Passa quan l'aire fred queda atrapat a
 * baix i per sobre hi entra aire més temperat (Bucarest, 2/3-12-2026: -7 °C a terra, +2 a +3 °C cap als 600-900 m,
 * isoterma a 1.610 m; Kíev, el mateix dia, -7 °C i isoterma a 1.420 m). Open-Meteo dona la isoterma més ALTA, el sostre
 * d'aquesta capa, i la regla de la cota (que suposa que la temperatura baixa amb l'altura) donava 1.100-1.500 m amb el
 * terra glaçat: una cota que deia "pluja aquí" on, si precipita, arriba glaçat (neu, grànuls de gel o pluja gelant).
 * Que hi hagi cota o no depèn de com sigui de càlida i gruixuda la capa: si fon la neu, per sota cau líquida i es glaça
 * en tocar terra; si gairebé no passa de 0 °C, la neu arriba a terra (Minsk, 30-11-2026: +0,4 °C a 750 m). Amb només la
 * isoterma més alta i la temperatura a terra no es pot saber, així que no es dona cap xifra i es diu que no es pot
 * calcular (snowLevelText.ts). La isoterma sí que és real i es mostra.
 * Si la cota queda per sota del lloc, la xifra no contradiu el terra glaçat i es manté.
 */
export const isSnowLevelInversion = (freezingLevel: unknown, elevation: number, temp2m: unknown): boolean =>
    isFiniteNumber(freezingLevel) && isFiniteNumber(temp2m)
    && temp2m <= 0
    && freezingLevel - SNOW.FREEZING_BUFFER > elevation;

/**
 * Cota de neu d'una hora tenint en compte el lloc: la de calculateSnowLevel, o null si no hi ha isoterma o si hi ha
 * inversió (isSnowLevelInversion). `temp2m` és la temperatura CRUA del model a 2 m (en °C), de la mateixa hora.
 */
export const resolveSnowLevel = (freezingLevel: unknown, elevation: number, temp2m: unknown): number | null =>
    isSnowLevelInversion(freezingLevel, elevation, temp2m) ? null : calculateSnowLevel(freezingLevel);
/** Què arriba a terra si hi precipita: pluja, aiguaneu, neu o, amb inversió, no es pot dir (surfacePrecipType). */
export type SurfacePrecipType = 'rain' | 'sleet' | 'snow' | 'inversion';

/**
 * Què arribaria a terra si ara hi precipités, quan la precipitació no la porta el model (el radar veu pluja que la
 * previsió no té, i el radar no distingeix la pluja de la neu): la mateixa regla que converteix la pluja del model en neu
 * o aiguaneu (determineSnowCode), amb la temperatura a 2 m, la isoterma 0 °C i l'altitud del lloc. Així la icona d'ara i
 * els avisos del radar diuen el mateix que la Previsió, les 24 hores i el giny de la cota.
 * 'inversion' (isSnowLevelInversion): la regla hi diria neu, però en aquestes hores el que s'observa sobretot és pluja
 * que es glaça en tocar terra (62 %, i neu el 20 %: 45 aeroports europeus, hivern 2025-26), i sense el diagnòstic del
 * model no es pot saber quina de les dues és.
 */
export const surfacePrecipType = (temp: number, freezingLevel: number, elevation: number): SurfacePrecipType => {
    if (isSnowLevelInversion(freezingLevel, elevation, temp)) return 'inversion';
    const code = determineSnowCode(61, temp, freezingLevel, elevation, 0);
    if (isSnowCode(code)) return 'snow';
    if (isSleetCode(code)) return 'sleet';
    return 'rain';
};
