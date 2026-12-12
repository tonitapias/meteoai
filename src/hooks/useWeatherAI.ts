// src/hooks/useWeatherAI.ts
import { useState, useEffect, useRef, startTransition } from 'react';
import { 
    ExtendedWeatherData, 
    ShortRangeAgreement,
    AIPredictionResult 
} from '../types/weatherLogicTypes';

import { generateAIPrediction } from '../utils/aiContext';
import { resolveDustAdvisory } from '../utils/rules/aerosolRules';
import { isMostlyCloudy } from '../utils/rules/cloudRules';
import {
    getGeminiAnalysis,
    evaluateRulesRisk,
    TacticalTip,
    TacticalRiskLevel, 
    TacticalHazardType,
    type AiAirQualityInput,
    type RiskDetail
} from '../services/geminiService';
import { lightningBand, LIGHTNING_NEAR_KM, type LightningNearby } from '../services/lightningService';
import { resolveLocalDate } from '../utils/weatherMath';
import { Language } from '../translations';
import { WeatherUnit } from '../utils/formatters';

// DOCTRINA RISC ZERO: Eixamplem la interfície legacy sobreescrivint 'tips'
// i afegint suport natiu per al semàfor de risc i perills severs de muntanya.
export interface AIAnalysisState extends Omit<AIPredictionResult, 'tips'> {
    tips?: (TacticalTip | string)[];
    risk_level?: TacticalRiskLevel;
    hazard_type?: TacticalHazardType;
    tactical_reasoning?: string;
    risk_detail?: RiskDetail;
    source?: string;
    // Procedència real de l'anàlisi (gemini/groq/emergency), independent
    // del text decoratiu de 'source'. Absent mentre només hi ha el fallback local.
    engine?: 'gemini' | 'groq' | 'emergency' | 'unknown';
}

// Mentre la IA respon, la targeta mostra l'esquelet (anàlisi null), no el resum local: abans es pintava el resum fet amb
// les regles i, uns segons després, el text de la IA el substituïa, i semblava que la previsió canviava sola. El resum
// local queda per quan la IA no respon.
// Marge abans de treure l'anàlisi d'una consulta anterior: una resposta de la cache arriba en mil·lisegons i, sense
// aquest marge, l'esquelet hi faria un parpelleig.
export const AI_SKELETON_GRACE_MS = 300;
// Temps màxim amb l'esquelet. El worker sempre contesta (IA o escut d'emergència) en uns 12 s com a molt, però si la
// xarxa es penja la crida pot esperar fins als 30 s: als 10 s surt el resum local i, si després arriba la IA, el substitueix.
export const AI_WAIT_MAX_MS = 10000;

interface AQIData {
    current?: {
        european_aqi?: number | null;
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

export function useWeatherAI(
    weatherData: ExtendedWeatherData | null, 
    aqiData: AQIData | null, 
    lang: Language, 
    unit: WeatherUnit, 
    // Acord entre models de les pròximes 6 hores (shortRangeAgreementRules): la insígnia de l'anàlisi.
    reliability: ShortRangeAgreement | null,
    // Codi de temps ja passat per l'orquestrador (getRealTimeWeatherCode) — el mateix que
    // veu l'usuari a la capçalera. Sense ell, la IA llegiria el codi BRUT del model
    // (p.ex. el 45 d'ICON) i se saltaria la política de boira (visibilityRules.resolveFog).
    effectiveCode: number | null = null,
    // % efectiu de núvols d'"ara" (useCurrentConditions): la IA descriu el cel igual que la capçalera.
    effectiveCloudCover: number | null = null,
    // Llamps observats a prop ara mateix (Meteosat-12, useLightningNearby): telemetria i tallafocs de la IA.
    lightning: LightningNearby | null = null,
    // La primera consulta de llamps d'aquesta ubicació ja ha acabat. Mentre no, l'anàlisi espera uns segons: si no,
    // en obrir l'app al costat d'una tempesta es feien dues crides a la IA (la primera sense llamps, que a més es
    // quedava a la cache com si no n'hi hagués).
    lightningSettled: boolean = true,
    // La qualitat de l'aire ja ha arribat (o ha fallat). La previsió no l'espera (vegeu useWeather): si encara és en
    // camí, l'anàlisi també espera uns segons, com amb els llamps, per no fer-ne una sense i una altra amb.
    aqiSettled: boolean = true
) {
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysisState | null>(null);
  // startedKey: l'última anàlisi que ha arrencat de debò (és la que hi ha a la pantalla i no cal repetir-la).
  // wantedKey: l'última consulta demanada, la que ha de guanyar.
  const startedKey = useRef<string>("");
  const wantedKey = useRef<string>("");

  useEffect(() => {
    // 1. Validació inicial (Risc Zero)
    if (!weatherData?.current) return;
    const current = weatherData.current;
    
    if (current.weather_code === undefined || current.weather_code === null) return;

    // 2. Construcció de la clau única per evitar re-càlculs innecessaris
    const wd = weatherData as Record<string, unknown>;
    const loc = wd?.['location'] as Record<string, unknown> | undefined;

    const latVal = loc?.['latitude'] ?? wd?.['latitude'] ?? 0;
    const lonVal = loc?.['longitude'] ?? wd?.['longitude'] ?? 0;

    const lat = Number(latVal).toFixed(3);
    const lon = Number(lonVal).toFixed(3);
    const weatherCode = current.weather_code;
    
    const aqiVal = aqiData?.current?.european_aqi ?? 0;
    // Nivell, causa i marge: un canvi de "Temperatura ±3°" a "±4°" també ha de refer la insígnia.
    const relLevel = reliability ? `${reliability.level}:${reliability.cause ?? '-'}:${reliability.tempMarginC ?? '-'}` : 'none';
    const currentRecord = current as unknown as Record<string, unknown>;
    const dustKind = resolveDustAdvisory(aqiData?.current, currentRecord.relative_humidity_2m as number | undefined, currentRecord.precipitation as number | undefined).kind;
    // Només la variant (no el % cru), perquè el cel no recalculi la IA a cada canvi de núvols.
    const mostlyCloudy = isMostlyCloudy(effectiveCode ?? Number(weatherCode), effectiveCloudCover);
    // Previsió desada (sense connexió o API caiguda, vegeu utils/offlineSnapshot.ts): només l'anàlisi local, feta amb
    // les mateixes dades de la pantalla. No es demana cap anàlisi nova sobre dades velles, i la clau diferent fa que,
    // quan torni la previsió nova, l'anàlisi remota s'hi faci encara que la resta de la clau coincideixi.
    const isOfflineSnapshot = !!weatherData.offlineSnapshot;
    // Dia local de la població: el text de la IA diu "demà" i "dimecres". Sense el dia a la clau, amb l'app oberta i la
    // mateixa situació, els refrescos de després de mitjanit no demanaven cap anàlisi nova i el "demà" d'ahir es quedava
    // a la pantalla (desfasament temporal del 24/11/2026).
    const utcOffset = typeof wd?.['utc_offset_seconds'] === 'number' ? (wd['utc_offset_seconds'] as number) : undefined;
    const localDay = resolveLocalDate((current as unknown as Record<string, unknown>).time, utcOffset) ?? 'x';
    // Llamps: només la banda de distància (cap, o trams de 10 km fins a 50), no els km exactes de cada refresc.
    const currentKey = `${lat}-${lon}-${weatherCode}-${effectiveCode ?? 'x'}-${lang}-${unit}-${aqiVal}-${relLevel}-${dustKind ?? 'n'}-${mostlyCloudy ? 'mc' : 'c'}-${lightningBand(lightning)}-${isOfflineSnapshot ? 'desada' : 'nova'}-${localDay}`;

    // 3. Circuit Breaker (Prevenció d'infinites crides a la xarxa o renders)
    wantedKey.current = currentKey;
    if (startedKey.current === currentKey) return;

    const fetchAI = async () => {
      // Només la consulta vigent i que ha arrencat toca la pantalla: la resposta (o l'espera) d'una consulta anterior
      // no s'hi barreja.
      const isCurrent = () => startedKey.current === currentKey && wantedKey.current === currentKey;
      // Com a transició: arriba sola uns segons després de la previsió, sovint mentre l'usuari ja toca la pantalla, i així
      // React l'interromp en lloc de fer-lo esperar (INP).
      const show = (next: AIAnalysisState | null) => {
        if (isCurrent()) startTransition(() => setAiAnalysis(next));
      };
      const timers: ReturnType<typeof setTimeout>[] = [];
      let localAnalysis: AIAnalysisState | null = null;
      try {
        // Previsió local determinística: el resum de suport si la IA no respon.
        const local = generateAIPrediction(
          current, weatherData.daily, weatherData.hourly,
          aqiVal, lang, effectiveCode, reliability, unit, dustKind,
          !!lightning && lightning.nearestKm <= LIGHTNING_NEAR_KM,
          effectiveCloudCover
        );
        // El nivell de risc del resum local és el de les regles (el tallafocs de les mateixes 6 hores), no un AMBER per
        // defecte: abans sortia "Avís precaució" sense cap motiu quan la IA no responia i amb la previsió desada. La
        // resposta de la IA només el pot mantenir o pujar (vegeu evaluateRulesRisk).
        const fallback: AIAnalysisState = { ...local, ...evaluateRulesRisk(weatherData, dustKind, lightning) };
        localAnalysis = fallback;
        if (isOfflineSnapshot) {
          show(fallback);
          return;
        }

        // Mentre la IA respon, l'esquelet (vegeu AI_SKELETON_GRACE_MS i AI_WAIT_MAX_MS).
        timers.push(setTimeout(() => show(null), AI_SKELETON_GRACE_MS));
        timers.push(setTimeout(() => show(fallback), AI_WAIT_MAX_MS));

        // Crida externa a la telemetria avançada (Gemini / Groq Worker)
        const gemini = await getGeminiAnalysis(weatherData, lang, effectiveCode, aqiData as AiAirQualityInput | null, effectiveCloudCover, lightning, reliability);
        timers.forEach(clearTimeout);

        // L'escut d'emergència del worker (Gemini i Groq caiguts) no és cap anàlisi ("Connexió perduda" i un AMBER fix):
        // per a això hi ha el resum local, fet amb les dades de la pantalla.
        if (!gemini || !gemini.text || gemini.engine === 'emergency') {
          show(fallback);
          return;
        }
        show({
          ...fallback,
          text: gemini.text,
          // Risc Zero: Assegurem que 'tips' sigui realment un Array abans de sobreescriure
          tips: Array.isArray(gemini.tips) ? gemini.tips : fallback.tips,
          // Propagació de la telemetria tàctica (Semàfor de risc i alertes severes)
          risk_level: gemini.risk_level || fallback.risk_level,
          hazard_type: gemini.hazard_type || fallback.hazard_type,
          tactical_reasoning: gemini.tactical_reasoning || fallback.tactical_reasoning,
          // Sense recurs al resum local: el seu detall no explica la resposta de la IA.
          risk_detail: gemini.risk_detail,
          source: 'MeteoToni AI Network',
          engine: gemini.engine
        });
      } catch (e) {
        timers.forEach(clearTimeout);
        console.error("🚨 Error useWeatherAI:", e);
        // Si l'error ve després de fer el resum local, l'esquelet no es pot quedar per sempre.
        if (localAnalysis) show(localAnalysis);
      }
    };

    // La clau es dona per feta quan l'anàlisi ARRENCA, no en programar l'espera. Abans es marcava aquí mateix: si durant
    // els 500 ms arribaven dades noves amb la mateixa clau (un refresc), la neteja cancel·lava l'espera i el nou efecte
    // veia la clau com a feta i no en programava cap altra. L'anàlisi no es feia mai i la pantalla es quedava amb
    // l'anterior, d'una altra consulta (text i insígnia inclosos).
    // Mentre no se sap si hi ha llamps, s'espera fins a 2,5 s (la consulta sol trigar ~1–1,5 s); quan arriba, l'efecte
    // es torna a executar i l'espera passa a 500 ms. Si tarda més, l'anàlisi surt igualment i es refà si hi ha llamps.
    // La qualitat de l'aire en camí fa esperar igual; si tarda més, l'anàlisi es refà quan arriba (canvia aqiVal).
    const timer = setTimeout(() => {
      startedKey.current = currentKey;
      fetchAI();
    }, lightningSettled && aqiSettled ? 500 : 2500);
    return () => clearTimeout(timer);

  }, [weatherData, aqiData, lang, unit, reliability, effectiveCode, effectiveCloudCover, lightning, lightningSettled, aqiSettled]);

  return { aiAnalysis };
}