// src/components/widgets/hdDivergenceText.ts
// Textos de «Què hi veu l'HD» (ConsensusWidget i els seus dos detalls): el titular, la frase, els moments, la llegenda i
// les etiquetes de temps, en els quatre idiomes. Funcions pures sobre `HdDivergence` (utils/hdDivergence.ts). Diuen el fet
// (on i quant surt el model regional del marge dels globals), mai què cal fer.
import type { Language } from '../../translations';
import { formatDecimal, getSafeLocale, type WeatherUnit } from '../../utils/formatters';
import { isConsensusSnowRisk } from '../../utils/consensusMath';
import { snowCmFromWater } from '../../utils/precipKind';
import { toUserTemp, toUserTempDelta } from '../../utils/temperatureDetail';
import {
    arcSpan, HD_DIR_MIN_WIND, HD_DIR_THRESHOLD, HD_LANES, HD_THRESHOLDS, hoursInsideCount,
    type HdArc, type HdDivergence, type HdEpisode, type HdHour, type HdLane, type HdRange
} from '../../utils/hdDivergence';
import { getWindDirectionText } from './widgetHelpers';

type Lang = 'ca' | 'es' | 'en' | 'fr';
type LaneWord = HdLane | 'snow';

/** Hora i dia en frase: «a les 19 h», «de 6 a 11 h», «de divendres a les 22 h a dissabte a les 13 h». */
interface TimePhrases {
    hour: (h: number) => string;
    at: (day: string, h: number) => string;
    sameDay: (day: string, a: number, b: number) => string;
    across: (dayA: string, a: number, dayB: string, b: number) => string;
}

export type HdCellKind = 'inside' | 'tempUp' | 'tempDown' | 'windUp' | 'windDown' | 'gustUp' | 'gustDown' | 'rainUp' | 'rainDown';

type SideKey = Exclude<HdCellKind, 'inside'> | 'snowUp' | 'snowDown';

interface Strings {
    time: TimePhrases;
    eyebrow: string;
    until: string;
    headline: Record<'calm' | SideKey, string>;
    /** La frase: el tram i, a l'hora on més se n'allunya, l'HD contra el marge dels globals. */
    sub: { many: string; one: string; side: Record<SideKey, string> };
    calmSome: string;
    calmAll: string;
    moment: { temp: string; tempOne: string; wind: string; windOne: string; gust: string; gustOne: string; rain: string; snow: string; globals: string };
    period: string;
    rest: string;
    quiet: string;
    and: string;
    more: string;
    moreOne: string;
    laneShort: Record<LaneWord, string>;
    laneName: Record<LaneWord, string>;
    laneAria: { some: string; none: string };
    legend: Record<Exclude<HdCellKind, 'inside'> | 'snowUp' | 'snowDown' | 'inside', string>;
    railTitle: string;
    now: string;
    nowShort: string;
    compare: string;
    close: string;
    hours: { eyebrow: string; note: string; tabs: string };
    charts: { eyebrow: string; band: string; hint: string };
    /** Direcció del vent (detall «Vent» i moments de vent). */
    dir: { variable: string; note: string; moment: string };
}

// Català: «a la 1 h», «d'1 a 5 h», «d'11 a 13 h».
const caAt = (h: number) => (h === 1 ? 'a la 1 h' : `a les ${h} h`);
const caDe = (h: number) => (h === 1 || h === 11 ? `d'${h}` : `de ${h}`);
const esAt = (h: number) => (h === 1 ? 'a la 1 h' : `a las ${h} h`);
const hh00 = (h: number) => `${String(h).padStart(2, '0')}:00`;

const STRINGS: Record<Lang, Strings> = {
    ca: {
        time: {
            hour: h => `${String(h).padStart(2, '0')} h`,
            at: (day, h) => `${day} ${caAt(h)}`,
            sameDay: (day, a, b) => `${day} ${caDe(a)} a ${b} h`,
            across: (dayA, a, dayB, b) => `de ${dayA} ${caAt(a)} a ${dayB} ${caAt(b)}`,
        },
        eyebrow: 'Alta resolució · {model}',
        until: 'fins {when}',
        headline: {
            calm: '{model} i els globals diuen gairebé el mateix',
            tempUp: 'Fins a {d} per sobre del global més càlid',
            tempDown: 'Fins a {d} per sota del global més fred',
            windUp: 'Vent de fins a {v}, per sobre de tots els globals',
            windDown: 'Vent fins a {d} més fluix que el de tots els globals',
            gustUp: 'Ratxes de fins a {v}, per sobre de tots els globals',
            gustDown: 'Ratxes fins a {d} més fluixes que les de tots els globals',
            rainUp: 'Més pluja que tots els globals: fins a {v} en una hora',
            rainDown: 'Menys pluja que tots els globals: {d} menys en una hora',
            snowUp: 'Més neu que tots els globals: fins a {v} en una hora',
            snowDown: 'Menys neu que tots els globals: {d} menys en una hora',
        },
        sub: {
            many: '{span}, {model} {side}. {peakAt}: {hd} contra {range}.',
            one: '{span}, {model} {side}: {hd} contra {range}.',
            side: {
                tempUp: 'queda per sobre de tots els globals', tempDown: 'queda per sota de tots els globals',
                windUp: 'dona més vent que tots els globals', windDown: 'dona menys vent que tots els globals',
                gustUp: 'dona més ratxa que tots els globals', gustDown: 'dona menys ratxa que tots els globals',
                rainUp: 'dona més pluja que tots els globals', rainDown: 'dona menys pluja que tots els globals',
                snowUp: 'dona més neu que tots els globals', snowDown: 'dona menys neu que tots els globals',
            },
        },
        calmSome: '{n} de {m} hores dins del marge dels globals.',
        calmAll: 'Fins {when}, totes les hores dins del marge dels globals.',
        moment: { temp: 'Temperatura {a}–{b}', tempOne: 'Temperatura {a}', wind: 'Vent de {a}–{b}', windOne: 'Vent de {b}', gust: 'Ratxes de {a}–{b}', gustOne: 'Ratxa de {b}', rain: 'Pluja fins a {b}', snow: 'Neu fins a {b}', globals: 'globals {range}' },
        period: 'tot el període',
        rest: 'la resta',
        quiet: '{lanes}: {model} no surt del marge dels globals.',
        and: ' i ',
        more: 'I {n} moments més: toca un carril per veure\'ls hora a hora.',
        moreOne: 'I un moment més: toca un carril per veure\'l hora a hora.',
        laneShort: { temp: 'TEMP', wind: 'VENT', gust: 'RATXA', precip: 'PLUJA', snow: 'NEU' },
        laneName: { temp: 'Temperatura', wind: 'Vent', gust: 'Ratxa', precip: 'Pluja', snow: 'Neu' },
        laneAria: { some: '{lane} hora a hora: {n} hores fora del marge dels globals', none: '{lane} hora a hora: totes les hores dins del marge dels globals' },
        legend: { tempUp: 'més calor', tempDown: 'més fred', windUp: 'més vent', windDown: 'menys vent', gustUp: 'més ratxa', gustDown: 'menys ratxa', rainUp: 'més pluja', rainDown: 'menys pluja', snowUp: 'més neu', snowDown: 'menys neu', inside: 'dins del marge dels globals' },
        railTitle: 'Hora a hora · fora del marge dels globals',
        now: 'Ara · {hour}',
        nowShort: 'ara',
        compare: 'Compara els models',
        close: 'Tanca',
        hours: {
            eyebrow: 'Hora a hora · {model} contra els globals',
            note: 'Barra grisa: del global més baix al més alt (ECMWF, GFS, ICON i AIFS). Punt: {model}, de color quan en surt.',
            tabs: 'Magnitud',
        },
        charts: {
            eyebrow: 'Fins {when} · què dona cada model',
            band: 'marge dels globals',
            hint: 'Toca o passa per sobre d\'un gràfic per llegir una hora.',
        },
        dir: {
            variable: 'variable',
            note: 'Direcció: d\'on ve el vent a {model} (la fletxa, cap on va) i, a sota, als globals; de color si gira {deg}° o més amb vent de {kmh} km/h o més.',
            moment: 'Direcció {hd} · globals {globals}',
        },
    },
    es: {
        time: {
            hour: h => `${String(h).padStart(2, '0')} h`,
            at: (day, h) => `${day} ${esAt(h)}`,
            sameDay: (day, a, b) => `${day} de ${a} a ${b} h`,
            across: (dayA, a, dayB, b) => `del ${dayA} ${esAt(a)} al ${dayB} ${esAt(b)}`,
        },
        eyebrow: 'Alta resolución · {model}',
        until: 'hasta {when}',
        headline: {
            calm: '{model} y los globales dicen casi lo mismo',
            tempUp: 'Hasta {d} por encima del global más cálido',
            tempDown: 'Hasta {d} por debajo del global más frío',
            windUp: 'Viento de hasta {v}, por encima de todos los globales',
            windDown: 'Viento hasta {d} más flojo que el de todos los globales',
            gustUp: 'Rachas de hasta {v}, por encima de todos los globales',
            gustDown: 'Rachas hasta {d} más flojas que las de todos los globales',
            rainUp: 'Más lluvia que todos los globales: hasta {v} en una hora',
            rainDown: 'Menos lluvia que todos los globales: {d} menos en una hora',
            snowUp: 'Más nieve que todos los globales: hasta {v} en una hora',
            snowDown: 'Menos nieve que todos los globales: {d} menos en una hora',
        },
        sub: {
            many: '{span}, {model} {side}. {peakAt}: {hd} frente a {range}.',
            one: '{span}, {model} {side}: {hd} frente a {range}.',
            side: {
                tempUp: 'queda por encima de todos los globales', tempDown: 'queda por debajo de todos los globales',
                windUp: 'da más viento que todos los globales', windDown: 'da menos viento que todos los globales',
                gustUp: 'da más racha que todos los globales', gustDown: 'da menos racha que todos los globales',
                rainUp: 'da más lluvia que todos los globales', rainDown: 'da menos lluvia que todos los globales',
                snowUp: 'da más nieve que todos los globales', snowDown: 'da menos nieve que todos los globales',
            },
        },
        calmSome: '{n} de {m} horas dentro del margen de los globales.',
        calmAll: 'Hasta el {when}, todas las horas dentro del margen de los globales.',
        moment: { temp: 'Temperatura {a}–{b}', tempOne: 'Temperatura {a}', wind: 'Viento de {a}–{b}', windOne: 'Viento de {b}', gust: 'Rachas de {a}–{b}', gustOne: 'Racha de {b}', rain: 'Lluvia hasta {b}', snow: 'Nieve hasta {b}', globals: 'globales {range}' },
        period: 'todo el período',
        rest: 'el resto',
        quiet: '{lanes}: {model} no se sale del margen de los globales.',
        and: ' y ',
        more: 'Y {n} momentos más: toca una franja para verlos hora a hora.',
        moreOne: 'Y un momento más: toca una franja para verlo hora a hora.',
        laneShort: { temp: 'TEMP', wind: 'VIENTO', gust: 'RACHA', precip: 'LLUVIA', snow: 'NIEVE' },
        laneName: { temp: 'Temperatura', wind: 'Viento', gust: 'Racha', precip: 'Lluvia', snow: 'Nieve' },
        laneAria: { some: '{lane} hora a hora: {n} horas fuera del margen de los globales', none: '{lane} hora a hora: todas las horas dentro del margen de los globales' },
        legend: { tempUp: 'más calor', tempDown: 'más frío', windUp: 'más viento', windDown: 'menos viento', gustUp: 'más racha', gustDown: 'menos racha', rainUp: 'más lluvia', rainDown: 'menos lluvia', snowUp: 'más nieve', snowDown: 'menos nieve', inside: 'dentro del margen de los globales' },
        railTitle: 'Hora a hora · fuera del margen de los globales',
        now: 'Ahora · {hour}',
        nowShort: 'ahora',
        compare: 'Compara los modelos',
        close: 'Cerrar',
        hours: {
            eyebrow: 'Hora a hora · {model} frente a los globales',
            note: 'Barra gris: del global más bajo al más alto (ECMWF, GFS, ICON y AIFS). Punto: {model}, en color cuando se sale.',
            tabs: 'Magnitud',
        },
        charts: {
            eyebrow: 'Hasta {when} · qué da cada modelo',
            band: 'margen de los globales',
            hint: 'Toca o pasa por encima de un gráfico para leer una hora.',
        },
        dir: {
            variable: 'variable',
            note: 'Dirección: de dónde viene el viento en {model} (la flecha, hacia dónde va) y, debajo, en los globales; en color si gira {deg}° o más con viento de {kmh} km/h o más.',
            moment: 'Dirección {hd} · globales {globals}',
        },
    },
    en: {
        time: {
            hour: h => hh00(h),
            at: (day, h) => `${day} at ${hh00(h)}`,
            sameDay: (day, a, b) => `${day} from ${hh00(a)} to ${hh00(b)}`,
            across: (dayA, a, dayB, b) => `from ${dayA} ${hh00(a)} to ${dayB} ${hh00(b)}`,
        },
        eyebrow: 'High resolution · {model}',
        until: 'until {when}',
        headline: {
            calm: '{model} and the global models say almost the same',
            tempUp: 'Up to {d} warmer than the warmest global model',
            tempDown: 'Up to {d} colder than the coldest global model',
            windUp: 'Wind of up to {v}, above every global model',
            windDown: 'Wind up to {d} lighter than in every global model',
            gustUp: 'Gusts of up to {v}, above every global model',
            gustDown: 'Gusts up to {d} weaker than in every global model',
            rainUp: 'More rain than every global model: up to {v} in an hour',
            rainDown: 'Less rain than every global model: {d} less in an hour',
            snowUp: 'More snow than every global model: up to {v} in an hour',
            snowDown: 'Less snow than every global model: {d} less in an hour',
        },
        sub: {
            many: '{span}, {model} {side}. {peakAt}: {hd} vs {range}.',
            one: '{span}, {model} {side}: {hd} vs {range}.',
            side: {
                tempUp: 'stays above every global model', tempDown: 'stays below every global model',
                windUp: 'gives stronger wind than every global model', windDown: 'gives lighter wind than every global model',
                gustUp: 'gives stronger gusts than every global model', gustDown: 'gives weaker gusts than every global model',
                rainUp: 'gives more rain than every global model', rainDown: 'gives less rain than every global model',
                snowUp: 'gives more snow than every global model', snowDown: 'gives less snow than every global model',
            },
        },
        calmSome: '{n} of {m} hours within the range of the global models.',
        calmAll: 'Until {when}, every hour within the range of the global models.',
        moment: { temp: 'Temperature {a}–{b}', tempOne: 'Temperature {a}', wind: 'Wind of {a}–{b}', windOne: 'Wind of {b}', gust: 'Gusts of {a}–{b}', gustOne: 'Gust of {b}', rain: 'Rain up to {b}', snow: 'Snow up to {b}', globals: 'global {range}' },
        period: 'whole period',
        rest: 'the rest',
        quiet: '{lanes}: {model} stays within the range of the global models.',
        and: ' and ',
        more: 'And {n} more moments: tap a lane to see them hour by hour.',
        moreOne: 'And one more moment: tap a lane to see it hour by hour.',
        laneShort: { temp: 'TEMP', wind: 'WIND', gust: 'GUST', precip: 'RAIN', snow: 'SNOW' },
        laneName: { temp: 'Temperature', wind: 'Wind', gust: 'Gust', precip: 'Rain', snow: 'Snow' },
        laneAria: { some: '{lane} hour by hour: {n} hours outside the range of the global models', none: '{lane} hour by hour: every hour within the range of the global models' },
        legend: { tempUp: 'warmer', tempDown: 'colder', windUp: 'stronger wind', windDown: 'lighter wind', gustUp: 'stronger gusts', gustDown: 'weaker gusts', rainUp: 'more rain', rainDown: 'less rain', snowUp: 'more snow', snowDown: 'less snow', inside: 'within the global range' },
        railTitle: 'Hour by hour · outside the global range',
        now: 'Now · {hour}',
        nowShort: 'now',
        compare: 'Compare models',
        close: 'Close',
        hours: {
            eyebrow: 'Hour by hour · {model} vs the global models',
            note: 'Grey bar: from the lowest to the highest global model (ECMWF, GFS, ICON and AIFS). Dot: {model}, coloured when outside.',
            tabs: 'Variable',
        },
        charts: {
            eyebrow: 'Until {when} · what each model gives',
            band: 'global range',
            hint: 'Tap or hover over a chart to read an hour.',
        },
        dir: {
            variable: 'variable',
            note: 'Direction: where the wind comes from in {model} (the arrow shows where it goes) and, below, in the global models; coloured if it turns {deg}° or more with wind of {kmh} km/h or more.',
            moment: 'Direction {hd} · global {globals}',
        },
    },
    fr: {
        time: {
            hour: h => `${String(h).padStart(2, '0')} h`,
            at: (day, h) => `${day} à ${h} h`,
            sameDay: (day, a, b) => `${day} de ${a} h à ${b} h`,
            across: (dayA, a, dayB, b) => `de ${dayA} ${a} h à ${dayB} ${b} h`,
        },
        eyebrow: 'Haute résolution · {model}',
        until: "jusqu'à {when}",
        headline: {
            calm: '{model} et les modèles globaux disent presque la même chose',
            tempUp: "Jusqu'à {d} au-dessus du modèle global le plus chaud",
            tempDown: "Jusqu'à {d} en dessous du modèle global le plus froid",
            windUp: "Vent jusqu'à {v}, au-dessus de tous les modèles globaux",
            windDown: "Vent jusqu'à {d} plus faible que dans tous les modèles globaux",
            gustUp: "Rafales jusqu'à {v}, au-dessus de tous les modèles globaux",
            gustDown: "Rafales jusqu'à {d} plus faibles que dans tous les modèles globaux",
            rainUp: "Plus de pluie que tous les modèles globaux : jusqu'à {v} en une heure",
            rainDown: 'Moins de pluie que tous les modèles globaux : {d} de moins en une heure',
            snowUp: "Plus de neige que tous les modèles globaux : jusqu'à {v} en une heure",
            snowDown: 'Moins de neige que tous les modèles globaux : {d} de moins en une heure',
        },
        sub: {
            many: '{span}, {model} {side}. {peakAt} : {hd} contre {range}.',
            one: '{span}, {model} {side} : {hd} contre {range}.',
            side: {
                tempUp: 'reste au-dessus de tous les modèles globaux', tempDown: 'reste en dessous de tous les modèles globaux',
                windUp: 'donne un vent plus fort que tous les modèles globaux', windDown: 'donne un vent plus faible que tous les modèles globaux',
                gustUp: 'donne des rafales plus fortes que tous les modèles globaux', gustDown: 'donne des rafales plus faibles que tous les modèles globaux',
                rainUp: 'donne plus de pluie que tous les modèles globaux', rainDown: 'donne moins de pluie que tous les modèles globaux',
                snowUp: 'donne plus de neige que tous les modèles globaux', snowDown: 'donne moins de neige que tous les modèles globaux',
            },
        },
        calmSome: '{n} heures sur {m} dans la fourchette des modèles globaux.',
        calmAll: "Jusqu'à {when}, toutes les heures dans la fourchette des modèles globaux.",
        moment: { temp: 'Température {a}–{b}', tempOne: 'Température {a}', wind: 'Vent de {a}–{b}', windOne: 'Vent de {b}', gust: 'Rafales de {a}–{b}', gustOne: 'Rafale de {b}', rain: "Pluie jusqu'à {b}", snow: "Neige jusqu'à {b}", globals: 'globaux {range}' },
        period: 'toute la période',
        rest: 'le reste',
        quiet: '{lanes} : {model} reste dans la fourchette des modèles globaux.',
        and: ' et ',
        more: 'Et {n} autres moments : touchez une bande pour les voir heure par heure.',
        moreOne: 'Et un autre moment : touchez une bande pour le voir heure par heure.',
        laneShort: { temp: 'TEMP', wind: 'VENT', gust: 'RAFALE', precip: 'PLUIE', snow: 'NEIGE' },
        laneName: { temp: 'Température', wind: 'Vent', gust: 'Rafale', precip: 'Pluie', snow: 'Neige' },
        laneAria: { some: '{lane} heure par heure : {n} heures hors de la fourchette des modèles globaux', none: '{lane} heure par heure : toutes les heures dans la fourchette des modèles globaux' },
        legend: { tempUp: 'plus chaud', tempDown: 'plus froid', windUp: 'vent plus fort', windDown: 'vent plus faible', gustUp: 'rafales plus fortes', gustDown: 'rafales plus faibles', rainUp: 'plus de pluie', rainDown: 'moins de pluie', snowUp: 'plus de neige', snowDown: 'moins de neige', inside: 'dans la fourchette des globaux' },
        railTitle: 'Heure par heure · hors de la fourchette des globaux',
        now: 'Maintenant · {hour}',
        nowShort: 'maint.',
        compare: 'Comparer les modèles',
        close: 'Fermer',
        hours: {
            eyebrow: 'Heure par heure · {model} face aux modèles globaux',
            note: 'Barre grise : du modèle global le plus bas au plus haut (ECMWF, GFS, ICON et AIFS). Point : {model}, en couleur quand il en sort.',
            tabs: 'Variable',
        },
        charts: {
            eyebrow: "Jusqu'à {when} · ce que donne chaque modèle",
            band: 'fourchette des globaux',
            hint: 'Touchez ou survolez un graphique pour lire une heure.',
        },
        dir: {
            variable: 'variable',
            note: "Direction : d'où vient le vent dans {model} (la flèche, où il va) et, en dessous, dans les modèles globaux ; en couleur s'il tourne de {deg}° ou plus avec un vent de {kmh} km/h ou plus.",
            moment: 'Direction {hd} · globaux {globals}',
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

/** Tram curt d'un episodi, per a les files: "dv 19 h", "dv 06 → 11 h" o "dv 22 h\n→ ds 13 h". */
export const spanLabel = (hours: ReadonlyArray<HdHour>, start: number, end: number, lang: Language | string): string => {
    const a = hours[start].time;
    const b = hours[end].time;
    if (start === end) return hourLabel(a, lang);
    if (a.slice(0, 10) === b.slice(0, 10)) {
        const t = hdStrings(lang).time;
        const from = t.hour(hourOf(a));
        // "06 → 11 h"; en anglès, "06:00 → 11:00".
        return `${weekdayShort(a, lang)} ${from.endsWith(' h') ? from.slice(0, -2) : from} → ${t.hour(hourOf(b))}`;
    }
    return `${hourLabel(a, lang)}\n→ ${hourLabel(b, lang)}`;
};

/** Tram en frase, en minúscula: "divendres a les 19 h", "divendres de 6 a 11 h", "de divendres a les 22 h a dissabte...". */
export const spanPhrase = (hours: ReadonlyArray<HdHour>, start: number, end: number, lang: Language | string): string => {
    const t = hdStrings(lang).time;
    const a = hours[start].time;
    const b = hours[end].time;
    const dayA = weekday(a, lang, 'long');
    if (start === end) return t.at(dayA, hourOf(a));
    if (a.slice(0, 10) === b.slice(0, 10)) return t.sameDay(dayA, hourOf(a), hourOf(b));
    return t.across(dayA, hourOf(a), weekday(b, lang, 'long'), hourOf(b));
};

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

/** La pluja d'aquesta hora es diu neu (en cm) si fa fred al regional o al global més fred (la regla d'abans). */
export const isSnowHour = (h: HdHour): boolean => isConsensusSnowRisk(h.hd.temp, h.globals.temp?.lo ?? null);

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

/** El número d'una magnitud, sense unitat ("13,1", "21", "1,2"). */
export const laneNumber = (lane: HdLane, value: number, snow: boolean, f: HdFormat): string =>
    lane === 'temp' ? tempNumber(value, f) : isKmh(lane) ? kmhNumber(value) : precipNumber(value, snow, f);

/** Un valor amb la seva unitat ("13,1°", "21 km/h", "1,2 mm"). */
export const formatLaneValue = (lane: HdLane, value: number, snow: boolean, f: HdFormat): string =>
    lane === 'temp' ? tempValue(value, f) : isKmh(lane) ? `${kmhNumber(value)} km/h` : `${precipNumber(value, snow, f)} ${precipUnit(snow)}`;

/** "9,6–12,7°", "3–27 km/h", "0–0,3 mm" (un sol valor si coincideixen). */
export const formatLaneRange = (lane: HdLane, r: HdRange, snow: boolean, f: HdFormat): string => {
    const lo = laneNumber(lane, r.lo, snow, f);
    const hi = laneNumber(lane, r.hi, snow, f);
    const body = lo === hi ? lo : `${lo}–${hi}`;
    return lane === 'temp' ? `${body}°` : isKmh(lane) ? `${body} km/h` : `${body} ${precipUnit(snow)}`;
};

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

export interface HdMoment {
    episode: HdEpisode;
    /** Curt, amb un salt de línia si travessa la mitjanit. */
    when: string;
    what: string;
    globals: string;
    delta: string;
    kind: HdCellKind;
    /** En un moment de vent o de ratxa, si la direcció de l'HD surt de la dels globals: l'hora on més gira. */
    dir: { deg: number; text: string } | null;
    aria: string;
}

export interface HdSummary {
    eyebrow: string;
    resolution: string | null;
    horizon: string;
    headline: string;
    sub: string;
    moments: HdMoment[];
    /** Les magnituds sense cap episodi, o els moments que no hi caben; null si no cal dir-ho. */
    footnote: { label: string; text: string } | null;
    now: { label: string; value: string } | null;
    snowLane: boolean;
    laneShort: Record<HdLane, string>;
    laneName: Record<HdLane, string>;
    laneAria: Record<HdLane, string>;
    legend: Array<{ kind: HdCellKind; label: string }>;
}

export const HD_MAX_MOMENTS = 3;

/** La pluja d'un episodi es diu neu si fa fred a l'hora on més en dona. */
export const episodeSnow = (d: HdDivergence, e: HdEpisode): boolean => e.lane === 'precip' && isSnowHour(d.hours[e.peak]);

/** La pluja del carril es diu neu si la majoria de les hores fan fred. */
export const isSnowLane = (d: HdDivergence): boolean => d.hours.filter(isSnowHour).length * 2 > d.hours.length;

export const laneNames = (d: HdDivergence, lang: Language | string): Record<HdLane, string> => {
    const t = hdStrings(lang);
    return { temp: t.laneName.temp, wind: t.laneName.wind, gust: t.laneName.gust, precip: isSnowLane(d) ? t.laneName.snow : t.laneName.precip };
};

const headlineFor = (d: HdDivergence, top: HdEpisode, ctx: HdFormat & { model: string }): { headline: string; sub: string } => {
    const t = hdStrings(ctx.lang);
    const snow = episodeSnow(d, top);
    const up = top.sign > 0;
    const kind = cellKind(top.lane, top.peakExcess);
    const key: SideKey = snow && kind === 'rainUp' ? 'snowUp' : snow && kind === 'rainDown' ? 'snowDown' : kind === 'inside' ? 'rainUp' : kind;
    const delta = top.lane === 'temp' ? tempDelta(top.peakExcess, ctx)
        : isKmh(top.lane) ? `${kmhNumber(top.peakExcess)} km/h`
            : `${precipNumber(top.peakExcess, snow, ctx)} ${precipUnit(snow)}`;
    const peakValue = formatLaneValue(top.lane, up ? top.hdRange.hi : top.hdRange.lo, snow, ctx);
    const headline = fill(t.headline[key], { d: delta, v: peakValue });

    // La frase compara l'hora on més se n'allunya (no els extrems de tot el tram: en un tram llarg, el cicle del dia fa que
    // es trepitgin, «1,6° a 4,3°» contra «2,6° a 8,5°», i no s'entén).
    const peak = d.hours[top.peak];
    const values = {
        span: capitalize(spanPhrase(d.hours, top.start, top.end, ctx.lang)),
        model: ctx.model,
        side: t.sub.side[key],
        peakAt: capitalize(atPhrase(peak.time, ctx.lang)),
        hd: formatLaneValue(top.lane, peak.hd[top.lane] ?? 0, snow, ctx),
        range: peak.globals[top.lane] ? formatLaneRange(top.lane, peak.globals[top.lane]!, snow, ctx) : '—',
    };
    return { headline, sub: fill(top.start === top.end ? t.sub.one : t.sub.many, values) };
};

/** L'hora de l'episodi on la direcció de l'HD més surt de la dels globals, si n'hi ha cap. */
const momentDir = (d: HdDivergence, e: HdEpisode, lang: Language | string): HdMoment['dir'] => {
    let best: HdHour | null = null;
    for (let i = e.start; i <= e.end; i++) {
        const h = d.hours[i];
        if (h.dir.off > 0 && (!best || h.dir.off > best.dir.off)) best = h;
    }
    if (!best || best.dir.hd === null || !best.dir.globals) return null;
    return {
        deg: best.dir.hd,
        text: fill(hdStrings(lang).dir.moment, { hd: dirText(best.dir.hd, lang), globals: dirArcText(best.dir.globals, lang) }),
    };
};

const momentFor = (d: HdDivergence, e: HdEpisode, ctx: HdFormat): HdMoment => {
    const t = hdStrings(ctx.lang);
    const snow = episodeSnow(d, e);
    const one = laneNumber(e.lane, e.hdRange.lo, snow, ctx) === laneNumber(e.lane, e.hdRange.hi, snow, ctx);
    const what = e.lane === 'temp'
        ? (one ? fill(t.moment.tempOne, { a: tempValue(e.hdRange.lo, ctx) }) : fill(t.moment.temp, { a: tempNumber(e.hdRange.lo, ctx), b: tempValue(e.hdRange.hi, ctx) }))
        : isKmh(e.lane)
            ? (() => {
                const many = e.lane === 'wind' ? t.moment.wind : t.moment.gust;
                const single = e.lane === 'wind' ? t.moment.windOne : t.moment.gustOne;
                const b = `${kmhNumber(e.hdRange.hi)} km/h`;
                return one ? fill(single, { b }) : fill(many, { a: kmhNumber(e.hdRange.lo), b });
            })()
            : fill(snow ? t.moment.snow : t.moment.rain, { b: formatLaneValue('precip', e.hdRange.hi, snow, ctx) });
    const globals = fill(t.moment.globals, { range: formatLaneRange(e.lane, e.globalRange, snow, ctx) });
    const dir = isKmh(e.lane) ? momentDir(d, e, ctx.lang) : null;
    return {
        episode: e,
        when: spanLabel(d.hours, e.start, e.end, ctx.lang),
        what,
        globals,
        delta: formatExcess(e.lane, e.peakExcess, snow, ctx),
        kind: cellKind(e.lane, e.peakExcess),
        dir,
        aria: `${capitalize(spanPhrase(d.hours, e.start, e.end, ctx.lang))}: ${what}; ${globals}${dir ? `; ${dir.text}` : ''}`,
    };
};

export const buildHdSummary = (
    d: HdDivergence,
    ctx: HdFormat & { model: string; resolutionKm: number | null }
): HdSummary => {
    const t = hdStrings(ctx.lang);
    const { model } = ctx;
    const lastTime = d.hours[d.hours.length - 1].time;
    const snowLane = isSnowLane(d);
    const names = laneNames(d, ctx.lang);

    const top = d.episodes[0];
    let headline: string;
    let sub: string;
    if (d.strong && top) {
        ({ headline, sub } = headlineFor(d, top, ctx));
    } else {
        headline = fill(t.headline.calm, { model });
        const inside = hoursInsideCount(d);
        sub = inside === d.hours.length
            ? fill(t.calmAll, { when: atPhrase(lastTime, ctx.lang) })
            : fill(t.calmSome, { n: inside, m: d.hours.length });
    }

    const moments = d.episodes.slice(0, HD_MAX_MOMENTS).map(e => momentFor(d, e, ctx));

    // Peu: les magnituds que no surten mai del marge, i els moments que no hi caben.
    const quietLanes = HD_LANES.filter(lane => !d.episodes.some(e => e.lane === lane));
    const hidden = Math.max(0, d.episodes.length - HD_MAX_MOMENTS);
    const notes: string[] = [];
    if (d.episodes.length > 0 && quietLanes.length > 0) {
        const list = quietLanes.map((l, i) => (i === 0 ? names[l] : names[l].toLowerCase()));
        const joined = list.length > 1 ? `${list.slice(0, -1).join(', ')}${t.and}${list[list.length - 1]}` : list[0];
        notes.push(fill(t.quiet, { lanes: joined, model }));
    }
    if (hidden > 0) notes.push(hidden === 1 ? t.moreOne : fill(t.more, { n: hidden }));
    const footnote = notes.length > 0 ? { label: d.strong ? t.period : t.rest, text: notes.join(' ') } : null;

    const first = d.hours[0];
    const now = first.hd.temp !== null && first.globals.temp
        ? {
            label: fill(t.now, { hour: hourText(first.time, ctx.lang) }),
            value: `${model} ${tempValue(first.hd.temp, ctx)} · ${fill(t.moment.globals, { range: formatLaneRange('temp', first.globals.temp, false, ctx) })}`,
        }
        : null;

    const laneShort = { temp: t.laneShort.temp, wind: t.laneShort.wind, gust: t.laneShort.gust, precip: snowLane ? t.laneShort.snow : t.laneShort.precip };
    const laneAria = {} as Record<HdLane, string>;
    for (const lane of HD_LANES) {
        const out = d.hours.filter(h => h.excess[lane] !== 0).length;
        laneAria[lane] = out > 0 ? fill(t.laneAria.some, { lane: names[lane], n: out }) : fill(t.laneAria.none, { lane: names[lane] });
    }

    // Llegenda: només els colors que surten al carril, i sempre «dins del marge».
    const present = new Set<HdCellKind>();
    d.hours.forEach(h => HD_LANES.forEach(lane => present.add(cellKind(lane, h.excess[lane]))));
    const order: Array<Exclude<HdCellKind, 'inside'>> = ['tempUp', 'tempDown', 'windUp', 'windDown', 'gustUp', 'gustDown', 'rainUp', 'rainDown'];
    const legend: Array<{ kind: HdCellKind; label: string }> = order.filter(k => present.has(k)).map(kind => ({
        kind,
        label: snowLane && kind === 'rainUp' ? t.legend.snowUp : snowLane && kind === 'rainDown' ? t.legend.snowDown : t.legend[kind],
    }));
    legend.push({ kind: 'inside', label: t.legend.inside });

    return {
        eyebrow: fill(t.eyebrow, { model }),
        resolution: ctx.resolutionKm !== null ? `${formatDecimal(ctx.resolutionKm, ctx.lang, 1, true)} km` : null,
        horizon: fill(t.until, { when: hourLabel(lastTime, ctx.lang) }),
        headline,
        sub,
        moments,
        footnote,
        now,
        snowLane,
        laneShort,
        laneName: names,
        laneAria,
        legend,
    };
};

// --- Colors i eix (targeta i detalls) ----------------------------------------------------------------------------------

/**
 * Calor rosa, fred blau cel; més vent turquesa (el color del vent als gràfics), menys vent llima; més ratxa ambre, menys
 * ratxa violeta; més pluja blava, menys pluja gris clar.
 */
const CELL_RGB: Record<Exclude<HdCellKind, 'inside'>, string> = {
    tempUp: '251,113,133',
    tempDown: '56,189,248',
    windUp: '45,212,191',
    windDown: '190,242,100',
    gustUp: '251,191,36',
    gustDown: '196,181,253',
    rainUp: '96,165,250',
    rainDown: '203,213,225',
};

/** Fons d'una cel·la: gris fosc dins del marge (més fosc de nit), el color de la diferència si en surt. */
export const cellColor = (lane: HdLane, excess: number, isDay: boolean): string => {
    const kind = cellKind(lane, excess);
    if (kind === 'inside') return isDay ? '#1c1f2b' : '#14161f';
    return `rgba(${CELL_RGB[kind]},${(0.5 + 0.5 * cellStrength(lane, excess)).toFixed(2)})`;
};

/** Color sòlid d'un tipus (punts i mostres de la llegenda). */
export const kindColor = (kind: HdCellKind): string => (kind === 'inside' ? '#1c1f2b' : `rgb(${CELL_RGB[kind]})`);

export const HD_DELTA_CLASS: Record<HdCellKind, string> = {
    tempUp: 'text-rose-300',
    tempDown: 'text-sky-300',
    windUp: 'text-teal-300',
    windDown: 'text-lime-300',
    gustUp: 'text-amber-300',
    gustDown: 'text-violet-300',
    rainUp: 'text-blue-300',
    rainDown: 'text-slate-300',
    inside: 'text-slate-400',
};

export interface HdAxisMark {
    index: number;
    label: string;
    /** El canvi de dia, més clar. */
    strong: boolean;
}

/** Sota el carril: «ara» al principi, el dia a cada mitjanit i «12» a cada migdia (sense trepitjar «ara»). */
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
