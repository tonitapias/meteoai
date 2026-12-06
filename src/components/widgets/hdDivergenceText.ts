// src/components/widgets/hdDivergenceText.ts
// Textos de «Què hi veu l'HD» (ConsensusWidget i els seus dos detalls): el titular, la frase, les quatre files i les
// etiquetes de temps, en els quatre idiomes. Funcions pures sobre `HdDivergence` (utils/hdDivergence.ts). Diuen el fet
// (on i quant surt el model regional del marge dels models globals), mai què cal fer.
//
// Les paraules de la comparació no jutgen el temps que fa: la temperatura és «més alta / més baixa» (mai «més calor»: a 2°
// no en fa), el vent «més fort / més fluix» i les ratxes «més fortes / més fluixes» (mai «més ratxa»). I sempre «els models
// globals», no «els globals» sol: qui no sap de models no entén de qui es parla.
import type { Language } from '../../translations';
import { CHART_COLORS } from '../../constants/chartColors';
import { formatDecimal, getSafeLocale, type WeatherUnit } from '../../utils/formatters';
import { snowCmFromWater } from '../../utils/precipKind';
import { toUserTemp, toUserTempDelta } from '../../utils/temperatureDetail';
import {
    arcSpan, HD_DIR_MIN_WIND, HD_DIR_THRESHOLD, HD_LANES, HD_THRESHOLDS, isStrongEpisode,
    type HdArc, type HdDivergence, type HdEpisode, type HdHour, type HdLane, type HdRange
} from '../../utils/hdDivergence';
import { getWindDirectionText } from './widgetHelpers';

type Lang = 'ca' | 'es' | 'en' | 'fr';
type LaneWord = HdLane | 'snow';

/** Hora i dia en frase: «19 h», «dissabte a les 19 h». */
interface TimePhrases {
    hour: (h: number) => string;
    at: (day: string, h: number) => string;
}

export type HdCellKind = 'inside' | 'tempUp' | 'tempDown' | 'windUp' | 'windDown' | 'gustUp' | 'gustDown' | 'rainUp' | 'rainDown';

type SideKey = Exclude<HdCellKind, 'inside'> | 'snowUp' | 'snowDown';
type Same = 'same' | 'almost';

interface Strings {
    time: TimePhrases;
    eyebrow: string;
    until: string;
    /** El titular, sense xifres: què hi veu l'HD respecte dels models globals. */
    headline: Record<Same | SideKey, string>;
    /** La frase: l'hora on més se n'allunya, la xifra de l'HD i el marge dels models globals a la mateixa hora. */
    sub: string;
    /** «de 7 a 13 km/h» (la unitat, al final; un sol valor si coincideixen). */
    range: (lo: string, hi: string, unit: string) => string;
    calm: string;
    /** La paraula de cada fila: com és l'HD respecte dels models globals. */
    verdict: Record<Same | SideKey, string>;
    /** «més fortes que els models globals»: la fila (per al lector de pantalla) i el subtítol del detall. */
    phrase: Record<Same | 'diff', string>;
    rowAria: string;
    and: string;
    laneName: Record<LaneWord, string>;
    /** Les pestanyes del detall, curtes perquè les quatre càpiguen en una fila a 320 px. */
    tabShort: Record<LaneWord, string>;
    nowShort: string;
    compare: string;
    compareSub: string;
    close: string;
    /** Sota cada hora del detall «Hora a hora»: «globals 8–12 km/h» (la nota de dalt ja diu que són els models globals). */
    globalsRange: string;
    hours: { eyebrow: string; tabs: string; count: string; out: string };
    charts: { eyebrow: string; band: string; hint: string };
    /** Direcció del vent (detall «Vent»). */
    dir: { variable: string; note: string };
}

// Català: «a la 1 h»; «d'1», «d'11», «d'1,2» (u, onze), però «de 7», «de 15,2».
const caAt = (h: number) => (h === 1 ? 'a la 1 h' : `a les ${h} h`);
const caDe = (n: string) => (/^11?(,\d+)?$/.test(n) ? `d'${n}` : `de ${n}`);
const esAt = (h: number) => (h === 1 ? 'a la 1 h' : `a las ${h} h`);
const hh00 = (h: number) => `${String(h).padStart(2, '0')}:00`;

const STRINGS: Record<Lang, Strings> = {
    ca: {
        time: {
            hour: h => `${String(h).padStart(2, '0')} h`,
            at: (day, h) => `${day} ${caAt(h)}`,
        },
        eyebrow: 'Alta resolució · {model}',
        until: 'fins {when}',
        headline: {
            same: '{model} diu el mateix que els models globals',
            almost: '{model} diu gairebé el mateix que els models globals',
            tempUp: '{model} hi veu temperatures més altes que els models globals',
            tempDown: '{model} hi veu temperatures més baixes que els models globals',
            windUp: '{model} hi veu vent més fort que els models globals',
            windDown: '{model} hi veu vent més fluix que els models globals',
            gustUp: '{model} hi veu ratxes més fortes que els models globals',
            gustDown: '{model} hi veu ratxes més fluixes que els models globals',
            rainUp: '{model} hi veu més pluja que els models globals',
            rainDown: '{model} hi veu menys pluja que els models globals',
            snowUp: '{model} hi veu més neu que els models globals',
            snowDown: '{model} hi veu menys neu que els models globals',
        },
        sub: '{at}: {hd}. Els models globals, {range}.',
        range: (lo, hi, unit) => (lo === hi ? `${lo}${unit}` : `${caDe(lo)} a ${hi}${unit}`),
        calm: "D'ara fins {when}, cap diferència clara.",
        verdict: {
            same: 'igual', almost: 'gairebé igual',
            tempUp: 'més alta', tempDown: 'més baixa', windUp: 'més fort', windDown: 'més fluix',
            gustUp: 'més fortes', gustDown: 'més fluixes', rainUp: 'més', rainDown: 'menys', snowUp: 'més', snowDown: 'menys',
        },
        phrase: {
            diff: '{verdict} que els models globals',
            same: 'igual que els models globals',
            almost: 'gairebé igual que els models globals',
        },
        rowAria: '{lane} hora a hora: {phrase}',
        and: ' i ',
        laneName: { temp: 'Temperatura', wind: 'Vent', gust: 'Ratxes', precip: 'Pluja', snow: 'Neu' },
        tabShort: { temp: 'Temp', wind: 'Vent', gust: 'Ratxes', precip: 'Pluja', snow: 'Neu' },
        nowShort: 'ara',
        compare: 'Compara els models',
        compareSub: '{model} i els {n} models globals, en gràfics',
        close: 'Tanca',
        globalsRange: 'globals {range}',
        hours: {
            eyebrow: 'Hora a hora · {model}',
            tabs: 'Magnitud',
            count: '{n} de {m} hores fora del marge',
            out: 'fora del marge',
        },
        charts: {
            eyebrow: 'Fins {when} · què dona cada model',
            band: 'marge dels models globals',
            hint: 'Toca o passa per sobre d\'un gràfic per llegir una hora.',
        },
        dir: {
            variable: 'variable',
            note: 'Direcció d\'on ve el vent: a dalt {model}, a sota els models globals. De color si gira {deg}° o més (vent de {kmh} km/h o més).',
        },
    },
    es: {
        time: {
            hour: h => `${String(h).padStart(2, '0')} h`,
            at: (day, h) => `${day} ${esAt(h)}`,
        },
        eyebrow: 'Alta resolución · {model}',
        until: 'hasta {when}',
        headline: {
            same: '{model} dice lo mismo que los modelos globales',
            almost: '{model} dice casi lo mismo que los modelos globales',
            tempUp: '{model} ve temperaturas más altas que los modelos globales',
            tempDown: '{model} ve temperaturas más bajas que los modelos globales',
            windUp: '{model} ve viento más fuerte que los modelos globales',
            windDown: '{model} ve viento más flojo que los modelos globales',
            gustUp: '{model} ve rachas más fuertes que los modelos globales',
            gustDown: '{model} ve rachas más flojas que los modelos globales',
            rainUp: '{model} ve más lluvia que los modelos globales',
            rainDown: '{model} ve menos lluvia que los modelos globales',
            snowUp: '{model} ve más nieve que los modelos globales',
            snowDown: '{model} ve menos nieve que los modelos globales',
        },
        sub: '{at}: {hd}. Los modelos globales, {range}.',
        range: (lo, hi, unit) => (lo === hi ? `${lo}${unit}` : `de ${lo} a ${hi}${unit}`),
        calm: 'Desde ahora hasta el {when}, ninguna diferencia clara.',
        verdict: {
            same: 'igual', almost: 'casi igual',
            tempUp: 'más alta', tempDown: 'más baja', windUp: 'más fuerte', windDown: 'más flojo',
            gustUp: 'más fuertes', gustDown: 'más flojas', rainUp: 'más', rainDown: 'menos', snowUp: 'más', snowDown: 'menos',
        },
        phrase: {
            diff: '{verdict} que los modelos globales',
            same: 'igual que los modelos globales',
            almost: 'casi igual que los modelos globales',
        },
        rowAria: '{lane} hora a hora: {phrase}',
        and: ' y ',
        laneName: { temp: 'Temperatura', wind: 'Viento', gust: 'Rachas', precip: 'Lluvia', snow: 'Nieve' },
        tabShort: { temp: 'Temp', wind: 'Viento', gust: 'Rachas', precip: 'Lluvia', snow: 'Nieve' },
        nowShort: 'ahora',
        compare: 'Compara los modelos',
        compareSub: '{model} y los {n} modelos globales, en gráficos',
        close: 'Cerrar',
        globalsRange: 'globales {range}',
        hours: {
            eyebrow: 'Hora a hora · {model}',
            tabs: 'Magnitud',
            count: '{n} de {m} horas fuera del margen',
            out: 'fuera del margen',
        },
        charts: {
            eyebrow: 'Hasta {when} · qué da cada modelo',
            band: 'margen de los modelos globales',
            hint: 'Toca o pasa por encima de un gráfico para leer una hora.',
        },
        dir: {
            variable: 'variable',
            note: 'Dirección de donde viene el viento: arriba {model}, debajo los modelos globales. En color si gira {deg}° o más (viento de {kmh} km/h o más).',
        },
    },
    en: {
        time: {
            hour: h => hh00(h),
            at: (day, h) => `${day} at ${hh00(h)}`,
        },
        eyebrow: 'High resolution · {model}',
        until: 'until {when}',
        headline: {
            same: '{model} says the same as the global models',
            almost: '{model} says almost the same as the global models',
            tempUp: '{model} sees higher temperatures than the global models',
            tempDown: '{model} sees lower temperatures than the global models',
            windUp: '{model} sees stronger wind than the global models',
            windDown: '{model} sees lighter wind than the global models',
            gustUp: '{model} sees stronger gusts than the global models',
            gustDown: '{model} sees weaker gusts than the global models',
            rainUp: '{model} sees more rain than the global models',
            rainDown: '{model} sees less rain than the global models',
            snowUp: '{model} sees more snow than the global models',
            snowDown: '{model} sees less snow than the global models',
        },
        sub: '{at}: {hd}. The global models: {range}.',
        range: (lo, hi, unit) => (lo === hi ? `${lo}${unit}` : `${lo} to ${hi}${unit}`),
        calm: 'From now until {when}, no clear difference.',
        verdict: {
            same: 'same', almost: 'almost the same',
            tempUp: 'higher', tempDown: 'lower', windUp: 'stronger', windDown: 'lighter',
            gustUp: 'stronger', gustDown: 'weaker', rainUp: 'more', rainDown: 'less', snowUp: 'more', snowDown: 'less',
        },
        phrase: {
            diff: '{verdict} than the global models',
            same: 'the same as the global models',
            almost: 'almost the same as the global models',
        },
        rowAria: '{lane} hour by hour: {phrase}',
        and: ' and ',
        laneName: { temp: 'Temperature', wind: 'Wind', gust: 'Gusts', precip: 'Rain', snow: 'Snow' },
        tabShort: { temp: 'Temp', wind: 'Wind', gust: 'Gusts', precip: 'Rain', snow: 'Snow' },
        nowShort: 'now',
        compare: 'Compare models',
        compareSub: '{model} and the {n} global models, as charts',
        close: 'Close',
        globalsRange: 'global {range}',
        hours: {
            eyebrow: 'Hour by hour · {model}',
            tabs: 'Variable',
            count: '{n} of {m} hours outside the range',
            out: 'outside the range',
        },
        charts: {
            eyebrow: 'Until {when} · what each model gives',
            band: 'global model range',
            hint: 'Tap or hover over a chart to read an hour.',
        },
        dir: {
            variable: 'variable',
            note: 'Where the wind comes from: {model} on top, the global models below. Coloured if it turns {deg}° or more (wind of {kmh} km/h or more).',
        },
    },
    fr: {
        time: {
            hour: h => `${String(h).padStart(2, '0')} h`,
            at: (day, h) => `${day} à ${h} h`,
        },
        eyebrow: 'Haute résolution · {model}',
        until: "jusqu'à {when}",
        headline: {
            same: '{model} dit la même chose que les modèles globaux',
            almost: '{model} dit presque la même chose que les modèles globaux',
            tempUp: '{model} voit des températures plus élevées que les modèles globaux',
            tempDown: '{model} voit des températures plus basses que les modèles globaux',
            windUp: '{model} voit un vent plus fort que les modèles globaux',
            windDown: '{model} voit un vent plus faible que les modèles globaux',
            gustUp: '{model} voit des rafales plus fortes que les modèles globaux',
            gustDown: '{model} voit des rafales plus faibles que les modèles globaux',
            rainUp: '{model} voit plus de pluie que les modèles globaux',
            rainDown: '{model} voit moins de pluie que les modèles globaux',
            snowUp: '{model} voit plus de neige que les modèles globaux',
            snowDown: '{model} voit moins de neige que les modèles globaux',
        },
        sub: '{at} : {hd}. Les modèles globaux : {range}.',
        range: (lo, hi, unit) => (lo === hi ? `${lo}${unit}` : `de ${lo} à ${hi}${unit}`),
        calm: "D'ici {when}, aucune différence nette.",
        verdict: {
            same: 'pareil', almost: 'presque pareil',
            tempUp: 'plus élevée', tempDown: 'plus basse', windUp: 'plus fort', windDown: 'plus faible',
            gustUp: 'plus fortes', gustDown: 'plus faibles', rainUp: 'plus', rainDown: 'moins', snowUp: 'plus', snowDown: 'moins',
        },
        phrase: {
            diff: '{verdict} que les modèles globaux',
            same: 'comme les modèles globaux',
            almost: 'presque comme les modèles globaux',
        },
        rowAria: '{lane} heure par heure : {phrase}',
        and: ' et ',
        laneName: { temp: 'Température', wind: 'Vent', gust: 'Rafales', precip: 'Pluie', snow: 'Neige' },
        tabShort: { temp: 'Temp', wind: 'Vent', gust: 'Rafales', precip: 'Pluie', snow: 'Neige' },
        nowShort: 'maint.',
        compare: 'Comparer les modèles',
        compareSub: '{model} et les {n} modèles globaux, en graphiques',
        close: 'Fermer',
        globalsRange: 'globaux {range}',
        hours: {
            eyebrow: 'Heure par heure · {model}',
            tabs: 'Variable',
            count: '{n} heures sur {m} hors de la fourchette',
            out: 'hors de la fourchette',
        },
        charts: {
            eyebrow: "Jusqu'à {when} · ce que donne chaque modèle",
            band: 'fourchette des modèles globaux',
            hint: 'Touchez ou survolez un graphique pour lire une heure.',
        },
        dir: {
            variable: 'variable',
            note: "D'où vient le vent : {model} en haut, les modèles globaux en dessous. En couleur s'il tourne de {deg}° ou plus (vent de {kmh} km/h ou plus).",
        },
    },
};

export const hdStrings = (lang: Language | string): Strings => STRINGS[(lang in STRINGS ? lang : 'en') as Lang];

/** Substitueix {clau} pel seu valor (amb una funció, perquè un "$" del valor no es reinterpreti). */
export const fill = (template: string, values: Record<string, string | number>): string =>
    template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));

const capitalize = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// --- Temps -------------------------------------------------------------------------------------------------------------

const dateOf = (isoTime: string): Date | null => {
    const [y, m, d] = isoTime.slice(0, 10).split('-').map(Number);
    return y && m && d ? new Date(Date.UTC(y, m - 1, d, 12)) : null;
};

const weekday = (isoTime: string, lang: Language | string, style: 'short' | 'long'): string => {
    const date = dateOf(isoTime);
    if (!date) return '';
    return new Intl.DateTimeFormat(getSafeLocale(lang as Language), { weekday: style, timeZone: 'UTC' })
        .format(date)
        .replace(/\.$/, '');
};

/** "dv" / "vie" / "Fri" / "ven": el dia de la setmana curt d'una hora ISO local, sense el punt final. */
export const weekdayShort = (isoTime: string, lang: Language | string): string => weekday(isoTime, lang, 'short');

const hourOf = (isoTime: string): number => Number(isoTime.slice(11, 13));

/** "19 h" / "19:00". */
export const hourText = (isoTime: string, lang: Language | string): string => hdStrings(lang).time.hour(hourOf(isoTime));

/** "dv 19 h" / "Fri 19:00". */
export const hourLabel = (isoTime: string, lang: Language | string): string =>
    `${weekdayShort(isoTime, lang)} ${hourText(isoTime, lang)}`;

/** "dissabte a les 16 h": una hora en frase. */
export const atPhrase = (isoTime: string, lang: Language | string): string =>
    hdStrings(lang).time.at(weekday(isoTime, lang, 'long'), hourOf(isoTime));

// --- Xifres ------------------------------------------------------------------------------------------------------------

const MINUS = '−';
const withMinus = (text: string): string => text.replace(/^-/, MINUS);
const signed = (text: string, value: number): string => (value > 0 ? `+${text}` : value < 0 ? `${MINUS}${text}` : text);

export interface HdFormat {
    lang: Language | string;
    unit: WeatherUnit;
}

/**
 * La precipitació d'aquesta hora es diu neu (en cm) si el motor hi diu neu o aiguaneu (HdHour.snow), com a la resta de
 * l'app: amb aiguaneu, la meitat de l'aigua és neu i, com a precipKind.ts, això ja fa la xifra en cm.
 * ABANS: neu si el regional o el global més fred feien 2 °C o menys. A Sant Feliu Sasserra (613 m, 06/12/2026), amb la
 * isoterma 0 °C entre 2.300 i 3.000 m, les nits a 1-2 °C (l'ECMWF a −4 °C) feien dir «Neu» i cm a la fila de la pluja.
 */
export const isSnowHour = (h: HdHour): boolean => h.snow >= 0.5;

/** Les sèries són en °C; en °F, enters (com la resta de l'app). */
export const tempNumber = (c: number, f: HdFormat): string =>
    f.unit === 'F' ? String(Math.round(toUserTemp(c, 'F'))) : withMinus(formatDecimal(c, f.lang, 1));
export const tempValue = (c: number, f: HdFormat): string => `${tempNumber(c, f)}°`;
const tempDelta = (dc: number, f: HdFormat): string => {
    const v = toUserTempDelta(Math.abs(dc), f.unit);
    return `${f.unit === 'F' ? Math.round(v) : formatDecimal(v, f.lang, 1)}°`;
};
const kmhNumber = (v: number): string => String(Math.round(Math.abs(v)));
/** Vent mitjà i ratxa: km/h enters. */
const isKmh = (lane: HdLane): boolean => lane === 'wind' || lane === 'gust';
const precipNumber = (mm: number, snow: boolean, f: HdFormat): string =>
    formatDecimal(Math.abs(snow ? snowCmFromWater(mm) : mm), f.lang, 1, true);
export const precipUnit = (snow: boolean): string => (snow ? 'cm' : 'mm');
/** Què va darrere del número: "°", " km/h", " mm" o " cm". */
const unitSuffix = (lane: HdLane, snow: boolean): string =>
    lane === 'temp' ? '°' : isKmh(lane) ? ' km/h' : ` ${precipUnit(snow)}`;

/** El número d'una magnitud, sense unitat ("13,1", "21", "1,2"). */
export const laneNumber = (lane: HdLane, value: number, snow: boolean, f: HdFormat): string =>
    lane === 'temp' ? tempNumber(value, f) : isKmh(lane) ? kmhNumber(value) : precipNumber(value, snow, f);

/** Un valor amb la seva unitat ("13,1°", "21 km/h", "1,2 mm"). */
export const formatLaneValue = (lane: HdLane, value: number, snow: boolean, f: HdFormat): string =>
    `${laneNumber(lane, value, snow, f)}${unitSuffix(lane, snow)}`;

/** "9,6–12,7°", "3–27 km/h", "0–0,3 mm" (un sol valor si coincideixen). */
export const formatLaneRange = (lane: HdLane, r: HdRange, snow: boolean, f: HdFormat): string => {
    const lo = laneNumber(lane, r.lo, snow, f);
    const hi = laneNumber(lane, r.hi, snow, f);
    return `${lo === hi ? lo : `${lo}–${hi}`}${unitSuffix(lane, snow)}`;
};

/** En frase: "de 7 a 13 km/h", "d'1,2 a 2,4 mm", "from 7 to 13 km/h"... */
export const rangePhrase = (lane: HdLane, r: HdRange, snow: boolean, f: HdFormat): string =>
    hdStrings(f.lang).range(laneNumber(lane, r.lo, snow, f), laneNumber(lane, r.hi, snow, f), unitSuffix(lane, snow));

/** "+21", "−2,5°", "+1,2 mm": quant surt del marge, amb signe. */
export const formatExcess = (lane: HdLane, excess: number, snow: boolean, f: HdFormat): string => {
    if (lane === 'temp') return signed(tempDelta(excess, f), excess);
    if (isKmh(lane)) return signed(kmhNumber(excess), excess);
    return signed(`${precipNumber(excess, snow, f)} ${precipUnit(snow)}`, excess);
};

// --- Direcció del vent -------------------------------------------------------------------------------------------------

/** "NO", "N", "SW": d'on ve el vent, en vuit punts i amb l'oest de l'idioma. */
export const dirText = (deg: number, lang: Language | string): string => getWindDirectionText(deg, lang);

/** "NO", "O–NO" o "variable" (si els globals no coincideixen ni en mig cercle). */
export const dirArcText = (arc: HdArc, lang: Language | string): string => {
    if (arcSpan(arc) > 180) return hdStrings(lang).dir.variable;
    const from = dirText(arc.from, lang);
    const to = dirText(arc.to, lang);
    return from === to ? from : `${from}–${to}`;
};

/** La nota del detall «Vent», amb els llindars de la comparació. */
export const dirNote = (lang: Language | string, model: string): string =>
    fill(hdStrings(lang).dir.note, { model, deg: HD_DIR_THRESHOLD, kmh: HD_DIR_MIN_WIND });

// --- Colors de les cel·les ---------------------------------------------------------------------------------------------

export const cellKind = (lane: HdLane, excess: number): HdCellKind => {
    if (excess === 0) return 'inside';
    const up = excess > 0;
    if (lane === 'temp') return up ? 'tempUp' : 'tempDown';
    if (lane === 'wind') return up ? 'windUp' : 'windDown';
    if (lane === 'gust') return up ? 'gustUp' : 'gustDown';
    return up ? 'rainUp' : 'rainDown';
};

/** 0–1: com de lluny surt (en llindars, saturat a 3), per a la intensitat del color de la cel·la. */
export const cellStrength = (lane: HdLane, excess: number): number =>
    Math.min(1, Math.abs(excess) / (HD_THRESHOLDS[lane] * 3));

// --- Resum de la targeta -----------------------------------------------------------------------------------------------

/**
 * La paraula d'una fila: igual; gairebé igual (només diferències petites, que es veuen a «Hora a hora»); més o menys que
 * els models globals; o totes dues coses, en moments diferents.
 */
export type HdVerdict = Same | 'up' | 'down' | 'both';

export interface HdRow {
    lane: HdLane;
    name: string;
    verdict: HdVerdict;
    /** «igual», «més fortes», «més alta i més baixa». */
    word: string;
    /** El color de la paraula i de la icona: el de la diferència més clara de la fila ('inside' si no n'hi ha cap). */
    kind: HdCellKind;
    /** La franja (quan passa): només a les files amb alguna diferència clara. */
    strip: boolean;
    /** L'hora on s'obre «Hora a hora»: on més se n'allunya, o la primera diferència petita. */
    focus: number;
    /** «més fortes que els models globals» (el subtítol del detall). */
    phrase: string;
    aria: string;
}

export interface HdSummary {
    eyebrow: string;
    resolution: string | null;
    horizon: string;
    headline: string;
    sub: string;
    /** El color de la diferència del titular ('inside' si coincideixen). */
    kind: HdCellKind;
    rows: HdRow[];
    /** Alguna fila porta franja (i cal l'eix de les hores). */
    hasStrips: boolean;
}

/** La precipitació d'un episodi es diu neu si el motor hi diu neu a l'hora on més en dona (isSnowHour). */
export const episodeSnow = (d: HdDivergence, e: HdEpisode): boolean => e.lane === 'precip' && isSnowHour(d.hours[e.peak]);

/** La precipitació en joc en una hora (mm): la més gran de l'HD i dels models globals. */
const precipAt = (h: HdHour): number => Math.max(0, h.hd.precip ?? 0, h.globals.precip?.hi ?? 0);

/**
 * La fila es diu «Neu» (i tot en cm) si el que cau a la finestra és sobretot neu: com a precipKind.ts, mana el que cau més
 * (l'aigua de la neu, almenys la meitat del total). Sense precipitació a cap model, si la majoria de les hores hi nevaria.
 */
export const isSnowLane = (d: HdDivergence): boolean => {
    const total = d.hours.reduce((sum, h) => sum + precipAt(h), 0);
    if (total > 0) {
        const snowWater = d.hours.reduce((sum, h) => sum + precipAt(h) * h.snow, 0);
        return snowWater >= total - snowWater;
    }
    return d.hours.filter(isSnowHour).length * 2 > d.hours.length;
};

export const laneNames = (d: HdDivergence, lang: Language | string): Record<HdLane, string> => {
    const t = hdStrings(lang);
    return { temp: t.laneName.temp, wind: t.laneName.wind, gust: t.laneName.gust, precip: isSnowLane(d) ? t.laneName.snow : t.laneName.precip };
};

/** «més ratxa», «menys neu»...: el costat i la magnitud d'un episodi. */
const sideOf = (d: HdDivergence, e: HdEpisode): SideKey => {
    const kind = cellKind(e.lane, e.peakExcess) as Exclude<HdCellKind, 'inside'>;
    if (!episodeSnow(d, e)) return kind;
    return kind === 'rainUp' ? 'snowUp' : 'snowDown';
};

const rowFor = (d: HdDivergence, lane: HdLane, name: string, t: Strings): HdRow => {
    const episodes = d.episodes.filter(e => e.lane === lane);
    const clear = episodes.filter(isStrongEpisode);
    const first = clear[0];
    const other = first ? clear.find(e => e.sign !== first.sign) : undefined;
    if (!first) {
        const verdict: Same = episodes.length > 0 ? 'almost' : 'same';
        const earliest = episodes.reduce<HdEpisode | null>((a, e) => (!a || e.start < a.start ? e : a), null);
        const phrase = t.phrase[verdict];
        return {
            lane, name, verdict, word: t.verdict[verdict], kind: 'inside', strip: false,
            focus: earliest?.start ?? 0, phrase, aria: fill(t.rowAria, { lane: name, phrase }),
        };
    }
    const word = (other ? [first, other] : [first]).map(e => t.verdict[sideOf(d, e)]).join(t.and);
    const phrase = fill(t.phrase.diff, { verdict: word });
    return {
        lane, name, word, phrase,
        verdict: other ? 'both' : first.sign > 0 ? 'up' : 'down',
        kind: cellKind(lane, first.peakExcess),
        strip: true,
        focus: first.peak,
        aria: fill(t.rowAria, { lane: name, phrase }),
    };
};

/** Les quatre files de la targeta (i el subtítol de cada pestanya del detall «Hora a hora»). */
export const buildHdRows = (d: HdDivergence, lang: Language | string): Record<HdLane, HdRow> => {
    const t = hdStrings(lang);
    const names = laneNames(d, lang);
    return Object.fromEntries(HD_LANES.map(lane => [lane, rowFor(d, lane, names[lane], t)])) as Record<HdLane, HdRow>;
};

export const buildHdSummary = (
    d: HdDivergence,
    ctx: HdFormat & { model: string; resolutionKm: number | null }
): HdSummary => {
    const t = hdStrings(ctx.lang);
    const { model } = ctx;
    const lastTime = d.hours[d.hours.length - 1].time;

    // El titular és la diferència clara més important; la frase, la seva hora més allunyada, amb les dues xifres d'aquella
    // hora (no els extrems de tot el tram: en un tram llarg, el cicle del dia fa que es trepitgin i no s'entén).
    const top = d.episodes.find(isStrongEpisode);
    let headline: string;
    let sub: string;
    if (top) {
        const snow = episodeSnow(d, top);
        const peak = d.hours[top.peak];
        const range = peak.globals[top.lane];
        headline = fill(t.headline[sideOf(d, top)], { model });
        sub = fill(t.sub, {
            at: capitalize(atPhrase(peak.time, ctx.lang)),
            hd: formatLaneValue(top.lane, peak.hd[top.lane] ?? 0, snow, ctx),
            range: range ? rangePhrase(top.lane, range, snow, ctx) : '—',
        });
    } else {
        headline = fill(d.episodes.length > 0 ? t.headline.almost : t.headline.same, { model });
        sub = fill(t.calm, { when: atPhrase(lastTime, ctx.lang) });
    }

    const byLane = buildHdRows(d, ctx.lang);
    const rows = HD_LANES.map(lane => byLane[lane]);

    return {
        eyebrow: fill(t.eyebrow, { model }),
        resolution: ctx.resolutionKm !== null ? `${formatDecimal(ctx.resolutionKm, ctx.lang, 1, true)} km` : null,
        horizon: fill(t.until, { when: hourLabel(lastTime, ctx.lang) }),
        headline,
        sub,
        kind: top ? cellKind(top.lane, top.peakExcess) : 'inside',
        rows,
        hasStrips: rows.some(r => r.strip),
    };
};

// --- Colors i eix (targeta i detalls) ----------------------------------------------------------------------------------

/**
 * Temperatura més alta rosa, més baixa blau cel; vent més fort turquesa (el color del vent als gràfics), més fluix llima;
 * ratxes més fortes ambre, més fluixes violeta; pluja blava, tant si en dona més com menys (fins al 04/12/2026, «menys
 * pluja» era gris clar i es confonia amb «igual»; la paraula de la fila i el signe del detall ja diuen el costat).
 */
const CELL_RGB: Record<Exclude<HdCellKind, 'inside'>, string> = {
    tempUp: '251,113,133',
    tempDown: '56,189,248',
    windUp: '45,212,191',
    windDown: '190,242,100',
    gustUp: '251,191,36',
    gustDown: '196,181,253',
    rainUp: '96,165,250',
    rainDown: '96,165,250',
};

/** Fons d'una cel·la: gris fosc dins del marge (més fosc de nit), el color de la diferència si en surt. */
export const cellColor = (lane: HdLane, excess: number, isDay: boolean): string => {
    const kind = cellKind(lane, excess);
    if (kind === 'inside') return isDay ? '#1c1f2b' : '#14161f';
    return `rgba(${CELL_RGB[kind]},${(0.5 + 0.5 * cellStrength(lane, excess)).toFixed(2)})`;
};

/** Color sòlid d'un tipus (punts dels detalls i línia de la miniatura). */
export const kindColor = (kind: HdCellKind): string => (kind === 'inside' ? '#1c1f2b' : `rgb(${CELL_RGB[kind]})`);

/** El mateix color amb transparència (el fons de les hores que en surten, al detall). */
export const kindTint = (kind: HdCellKind, alpha: number): string =>
    (kind === 'inside' ? 'transparent' : `rgba(${CELL_RGB[kind]},${alpha})`);

/**
 * El color de cada magnitud als detalls (la línia de l'HD a «Compara els models», la marca de la pestanya a «Hora a
 * hora»): la temperatura i la pluja com als gràfics de Previsió, el vent mitjà turquesa i les ratxes ambre (el de «més
 * fortes» a la targeta).
 */
export const HD_LANE_COLOR: Record<HdLane, string> = {
    temp: CHART_COLORS.temp.color,
    wind: CHART_COLORS.wind.color,
    gust: '#fbbf24',
    precip: CHART_COLORS.precip.color,
};

export const HD_DELTA_CLASS: Record<HdCellKind, string> = {
    tempUp: 'text-rose-300',
    tempDown: 'text-sky-300',
    windUp: 'text-teal-300',
    windDown: 'text-lime-300',
    gustUp: 'text-amber-300',
    gustDown: 'text-violet-300',
    rainUp: 'text-blue-300',
    rainDown: 'text-blue-300',
    inside: 'text-slate-400',
};

export interface HdAxisMark {
    index: number;
    label: string;
    /** El canvi de dia, més clar. */
    strong: boolean;
}

/** Sobre les franges: «ara» al principi, el dia a cada mitjanit i «12» a cada migdia (sense trepitjar «ara»). */
export const axisMarks = (hours: ReadonlyArray<{ time: string }>, lang: Language | string): HdAxisMark[] => {
    const marks: HdAxisMark[] = [{ index: 0, label: hdStrings(lang).nowShort, strong: false }];
    hours.forEach((h, i) => {
        if (i < 3) return;
        const hour = hourOf(h.time);
        if (hour === 0) marks.push({ index: i, label: weekdayShort(h.time, lang), strong: true });
        else if (hour === 12) marks.push({ index: i, label: '12', strong: false });
    });
    return marks;
};

/** Escala d'una magnitud als detalls: de tots els valors de l'HD i del marge dels globals, amb una mica d'aire. */
export const laneDomain = (d: HdDivergence, lane: HdLane): { min: number; max: number } => {
    const values: number[] = [];
    d.hours.forEach(h => {
        const v = h.hd[lane];
        if (v !== null) values.push(v);
        const r = h.globals[lane];
        if (r) values.push(r.lo, r.hi);
    });
    if (values.length === 0) return { min: 0, max: 1 };
    let min = Math.min(...values);
    let max = Math.max(...values);
    // La pluja sempre des de 0, i com a mínim fins a 1 mm (amb 0,1 mm d'escala tot semblaria un xàfec).
    if (lane === 'precip') return { min: 0, max: Math.max(1, max * 1.08) };
    const pad = Math.max((max - min) * 0.06, lane === 'temp' ? 0.5 : 2);
    min -= pad;
    max += pad;
    if (isKmh(lane)) min = Math.max(0, min);
    return { min, max };
};
