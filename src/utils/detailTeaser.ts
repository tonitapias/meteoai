// src/utils/detailTeaser.ts
// Valors d'ara per als destacats de la pestanya Ara (xips que porten a Detall o a Cel; vegeu HighlightsRow).
// Cada valor surt de la mateixa font i amb el mateix format que el seu giny: si la targeta diu 1019 hPa,
// el giny de pressió també ha de dir 1019. Els dies amb un protagonista a «Extrems del planeta» (un cicló de
// categoria 4 o 5, calor humida de perill, una alerta vermella...), aquest va el primer i n'obre la fitxa (el text
// el fa planetHeadline.ts).
import { getMoonPhaseName, getNamedMoonPhase } from './lunarPhases';
import { AQI_TRANSLATIONS, extractAqiData, getAqiLevel, getAqiSafeLang } from './aqiLevel';
import { formatVisibilityKm, resolveCurrentDisplayVisibility } from './visibilityDisplay';
import type { PlanetEntry, PlanetHeadlineIcon } from './planetNav';

export type DetailTeaserKey = 'planet' | 'pressure' | 'air' | 'moon' | 'visibility';

export interface DetailTeaserItem {
  key: DetailTeaserKey;
  text: string;
  /**
   * El valor sol, per a la llista de lectures d'Ara (etiqueta a l'esquerra, valor a la dreta; vegeu HighlightsRow):
   * "1032 hPa", "Moderada", "Minvant", "38,1 km". El del planeta és el titular sencer.
   */
  value?: string;
  /** Text curt del fenomen del planeta (de l'antiga línia «Vols més detall?»; ara no es mostra). */
  compactText?: string;
  /** El fenomen del planeta: la fitxa que obre i la icona del seu tipus. */
  entry?: PlanetEntry;
  icon?: PlanetHeadlineIcon;
}

export interface DetailTeaserTemplates {
  teaserPressure: string;
  teaserAir: string;
  teaserVisibility: string;
}

interface DetailTeaserInput {
  current: { pressure_msl?: unknown; visibility?: unknown; precipitation?: unknown } | null | undefined;
  /** aqiData.current, el mateix objecte que rep AqiWidget. */
  aqiCurrent: unknown;
  /** Codi de temps de la capçalera (política de boira), el mateix que rep VisibilityWidget. */
  effectiveCode: number | null | undefined;
  /** Rellotge de l'app (ms), el mateix instant que fa servir la targeta Fase lunar. */
  nowMs: number;
  lang: string;
  templates: DetailTeaserTemplates;
  /** El fenomen gros del dia, si n'hi ha (usePlanetHeadline). */
  planet?: { text: string; compactText: string; entry?: PlanetEntry; icon?: PlanetHeadlineIcon } | null;
}

const fill = (template: string, value: string) => template.replace('{v}', value);

export function buildDetailTeaser({ current, aqiCurrent, effectiveCode, nowMs, lang, templates, planet }: DetailTeaserInput): DetailTeaserItem[] {
  const items: DetailTeaserItem[] = [];

  if (planet) {
    items.push({
      key: 'planet',
      text: planet.text,
      value: planet.text,
      compactText: planet.compactText,
      ...(planet.entry ? { entry: planet.entry } : {}),
      ...(planet.icon ? { icon: planet.icon } : {}),
    });
  }

  // CircularGauge arrodoneix a l'enter.
  const pressure = current?.pressure_msl;
  if (typeof pressure === 'number' && Number.isFinite(pressure)) {
    const hPa = String(Math.round(pressure));
    items.push({ key: 'pressure', text: fill(templates.teaserPressure, hPa), value: `${hPa} hPa` });
  }

  const aqi = extractAqiData(aqiCurrent);
  if (aqi) {
    const label = AQI_TRANSLATIONS[getAqiSafeLang(lang)][getAqiLevel(aqi)];
    const lower = label.toLocaleLowerCase(lang);
    // La taula del giny va en majúscules ("MODERADA"): a la lectura, "Moderada".
    const value = lower.charAt(0).toLocaleUpperCase(lang) + lower.slice(1);
    items.push({ key: 'air', text: fill(templates.teaserAir, lower), value });
  }

  // Nom del dia (getNamedMoonPhase): el dia de la plena és "Lluna Plena", com a la targeta Fase lunar.
  const phase = getNamedMoonPhase(new Date(nowMs));
  if (Number.isFinite(phase)) {
    const name = getMoonPhaseName(phase, lang);
    items.push({ key: 'moon', text: name, value: name });
  }

  const { meters, bound } = resolveCurrentDisplayVisibility(current, effectiveCode);
  if (meters !== null) {
    const km = formatVisibilityKm(Math.max(0, meters), bound, getAqiSafeLang(lang));
    items.push({ key: 'visibility', text: fill(templates.teaserVisibility, km), value: `${km} km` });
  }

  return items;
}
