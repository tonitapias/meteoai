// src/utils/hazardTips.ts
import type { TacticalHazardType, TacticalRiskLevel, TacticalTip, TacticalTipCategory } from '../services/geminiService';
import type { Language } from '../translations';

type TipHazard = Exclude<TacticalHazardType, 'NONE'>;

/** Mateixes categories que demana el prompt del worker: vent, calor/fred, perills (tempesta, neu, boira, aire) i la resta. */
const TIP_CATEGORY: Record<TipHazard, TacticalTipCategory> = {
    WIND: 'WIND',
    HEAT: 'THERMAL',
    COLD: 'THERMAL',
    THERMAL: 'THERMAL',
    CONVECTIVE: 'HAZARD',
    SNOW_ICE: 'HAZARD',
    VISIBILITY: 'HAZARD',
    AIR_QUALITY: 'HAZARD',
    RAIN: 'SKY'
};

// Format "Perill: què pot passar" i com a molt 15 paraules, com els tips de la IA. Avisen del perill sense dir què s'ha
// de fer (abans: "Boira: Modereu la velocitat i encengueu els llums").
const TIP_TEXTS: Record<Language, Record<TipHazard, string>> = {
    ca: {
        WIND: 'Ratxes fortes: poden caure branques, testos i objectes solts',
        RAIN: 'Pluja intensa: possibles inundacions locals i molta aigua a la calçada',
        HEAT: 'Calor intensa: risc de cop de calor, sobretot a les hores centrals',
        COLD: 'Fred intens: risc de gel a voreres i carreteres',
        THERMAL: "Temperatures extremes: risc per a la salut a l'exterior",
        CONVECTIVE: 'Tempesta: llamps, ratxes fortes i possible pedra',
        SNOW_ICE: 'Neu o gel: terra relliscós i carreteres afectades',
        VISIBILITY: 'Boira: visibilitat molt reduïda',
        AIR_QUALITY: "Aire de mala qualitat: afecta sobretot les persones sensibles"
    },
    es: {
        WIND: 'Rachas fuertes: pueden caer ramas, macetas y objetos sueltos',
        RAIN: 'Lluvia intensa: posibles inundaciones locales y mucha agua en la calzada',
        HEAT: 'Calor intenso: riesgo de golpe de calor, sobre todo en las horas centrales',
        COLD: 'Frío intenso: riesgo de hielo en aceras y carreteras',
        THERMAL: 'Temperaturas extremas: riesgo para la salud al aire libre',
        CONVECTIVE: 'Tormenta: rayos, rachas fuertes y posible granizo',
        SNOW_ICE: 'Nieve o hielo: suelo resbaladizo y carreteras afectadas',
        VISIBILITY: 'Niebla: visibilidad muy reducida',
        AIR_QUALITY: 'Aire de mala calidad: afecta sobre todo a las personas sensibles'
    },
    fr: {
        WIND: "Fortes rafales : chutes possibles de branches, de pots et d'objets légers",
        RAIN: "Pluie intense : inondations locales possibles et beaucoup d'eau sur la chaussée",
        HEAT: 'Forte chaleur : risque de coup de chaleur, surtout aux heures chaudes',
        COLD: 'Froid intense : risque de verglas sur les trottoirs et les routes',
        THERMAL: 'Températures extrêmes : risque pour la santé en extérieur',
        CONVECTIVE: 'Orage : foudre, fortes rafales et grêle possible',
        SNOW_ICE: 'Neige ou verglas : sol glissant et routes perturbées',
        VISIBILITY: 'Brouillard : visibilité très réduite',
        AIR_QUALITY: 'Air de mauvaise qualité : touche surtout les personnes sensibles'
    },
    en: {
        WIND: 'Strong gusts: branches, pots and loose objects may fall',
        RAIN: 'Heavy rain: local flooding and standing water on roads possible',
        HEAT: 'Intense heat: risk of heatstroke, especially in the middle of the day',
        COLD: 'Intense cold: risk of ice on pavements and roads',
        THERMAL: 'Extreme temperatures: health risk outdoors',
        CONVECTIVE: 'Thunderstorm: lightning, strong gusts and possible hail',
        SNOW_ICE: 'Snow or ice: slippery ground and disrupted roads',
        VISIBILITY: 'Fog: greatly reduced visibility',
        AIR_QUALITY: 'Poor air quality: mainly affects sensitive people'
    }
};

/**
 * Un avís fix per al perill del bàner quan l'avís (AMBER/RED) arriba sense cap tip. Passa quan el tallafocs puja un GREEN
 * de la IA (que, per la "regla de ferro" del prompt, porta els tips buits), quan la IA no en dona cap o amb el resum local.
 * Sense avís o sense perill, res: la regla de ferro continua valent per al GREEN.
 */
export const getHazardFallbackTips = (
    level: TacticalRiskLevel | undefined,
    hazard: TacticalHazardType | undefined,
    lang: Language
): TacticalTip[] => {
    if ((level !== 'AMBER' && level !== 'RED') || !hazard || hazard === 'NONE') return [];
    const text = (TIP_TEXTS[lang] ?? TIP_TEXTS.ca)[hazard];
    return text ? [{ category: TIP_CATEGORY[hazard], text }] : [];
};
