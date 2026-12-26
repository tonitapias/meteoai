import { describe, expect, it } from 'vitest';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import { ARPEGE_BLEND_KEY } from './arpegeTemperatureBlend';
import { buildForecastProvenance, labelHours, matchingModelsByTime } from './forecastProvenance';

const times = (n: number): string[] =>
    Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 7, i)).toISOString().slice(0, 16));

interface Hour { rh: number; p: number; w: number }
// Cada "model" és una sèrie que es distingeix de les altres per la humitat.
const series = (id: number) => (i: number): Hour => ({ rh: 50 + id * 10 + (i % 3), p: 0, w: 10 + id });

const toComparison = (n: number, model: ((i: number) => Hour) | null) =>
    Array.from({ length: n }, (_, i) => {
        if (!model) return {};
        const h = model(i);
        return { relative_humidity_2m: h.rh, precipitation: h.p, wind_speed_10m: h.w };
    });

const ICON = series(1);
const ECMWF = series(2);
const OTHER = series(3); // un model que l'app no baixa (Météo-France, Met Office...)
const BLEND = (i: number): Hour => ({ rh: 99, p: 0.1, w: 1 + i }); // transició: no coincideix amb cap

const makeData = (opts: {
    n: number;
    primary: (i: number) => Hour;
    icon?: (i: number) => Hour;
    ecmwf?: (i: number) => Hour;
    hdHours?: number[];
    source?: string;
    currentHour?: number;
    aifs?: boolean;
}): ExtendedWeatherData => {
    const t = times(opts.n);
    const hourly: Record<string, unknown> = {
        time: t,
        relative_humidity_2m: t.map((_, i) => opts.primary(i).rh),
        precipitation: t.map((_, i) => opts.primary(i).p),
        wind_speed_10m: t.map((_, i) => opts.primary(i).w),
        temperature_2m: t.map(() => 10)
    };
    if (opts.hdHours) hourly[REGIONAL_TEMP_FLAG_KEY] = t.map((_, i) => (opts.hdHours!.includes(i) ? 1 : null));
    return {
        current: { time: `${t[opts.currentHour ?? 0].slice(0, 14)}15`, source: opts.source },
        hourly,
        daily: { time: [] },
        hourlyComparison: {
            icon: toComparison(opts.n, opts.icon ?? null),
            ecmwf: toComparison(opts.n, opts.ecmwf ?? null),
            gfs: toComparison(opts.n, null),
            aifs: t.map(() => (opts.aifs ? { temperature_2m: 9 } : {}))
        }
    } as unknown as ExtendedWeatherData;
};

describe('labelHours', () => {
    it('passa a ECMWF quan el seamless regional ja és ECMWF, i no es deixa enganyar per una hora que coincideix amb un altre', () => {
        // Varsòvia, 07-12-2026: DMI fins a ~70 h; una hora en què DMI i GFS donen el mateix; després DMI = ECMWF.
        const sets = [
            ['dmi_seamless'], ['knmi_seamless', 'dmi_seamless'], ['dmi_seamless'],
            ['gfs_global', 'gfs_seamless', 'dmi_seamless'], ['dmi_seamless'],
            ['ecmwf_ifs', 'dmi_seamless', 'metno_seamless'], ['ecmwf_ifs', 'knmi_seamless', 'dmi_seamless', 'metno_seamless']
        ];
        expect(labelHours(sets)).toEqual([
            'dmi_seamless', 'dmi_seamless', 'dmi_seamless', 'dmi_seamless', 'dmi_seamless', 'ecmwf_ifs', 'ecmwf_ifs'
        ]);
        // També quan el final de la previsió arriba poc després del relleu.
        expect(labelHours([['dmi_seamless'], ['dmi_seamless'], ['dmi_seamless'], ['ecmwf_ifs', 'dmi_seamless']]))
            .toEqual(['dmi_seamless', 'dmi_seamless', 'dmi_seamless', 'ecmwf_ifs']);
    });

    it("una hora en què ICON i ECMWF coincideixen enmig d'ICON és d'ICON", () => {
        const sets = [['icon_seamless'], ['icon_seamless'], ['icon_seamless', 'ecmwf_ifs'], ['icon_seamless']];
        expect(labelHours(sets)).toEqual(['icon_seamless', 'icon_seamless', 'icon_seamless', 'icon_seamless']);
    });

    it("la primera hora ambigua s'ajunta amb el model que ve després", () => {
        const sets = [['dmi_seamless', 'metno_seamless'], ['metno_seamless'], ['metno_seamless'], ['metno_seamless']];
        expect(labelHours(sets)).toEqual(['metno_seamless', 'metno_seamless', 'metno_seamless', 'metno_seamless']);
    });

    it('les hores sense coincidència entre dos models diferents queden sense model; enmig del mateix model, són seves', () => {
        expect(labelHours([['icon_seamless'], [], [], [], ['ecmwf_ifs']])).toEqual(['icon_seamless', null, null, null, 'ecmwf_ifs']);
        expect(labelHours([['icon_seamless'], [], ['icon_seamless']])).toEqual(['icon_seamless', 'icon_seamless', 'icon_seamless']);
    });
});

describe('matchingModelsByTime', () => {
    it("diu quins models són idèntics al best_match a cada hora", () => {
        const hourly = {
            time: ['2026-12-07T00:00', '2026-12-07T01:00'],
            relative_humidity_2m_best_match: [80, 70],
            precipitation_best_match: [0, 0.4],
            wind_speed_10m_best_match: [12, 9],
            relative_humidity_2m_meteofrance_seamless: [80, 71],
            precipitation_meteofrance_seamless: [0, 0.4],
            wind_speed_10m_meteofrance_seamless: [12, 9],
            relative_humidity_2m_ecmwf_ifs: [79, 70],
            precipitation_ecmwf_ifs: [0, 0.4],
            wind_speed_10m_ecmwf_ifs: [12, 9]
        };
        const result = matchingModelsByTime(hourly, ['meteofrance_seamless', 'ecmwf_ifs', 'ukmo_seamless']);
        expect(result.get('2026-12-07T00:00')).toEqual(['meteofrance_seamless']);
        expect(result.get('2026-12-07T01:00')).toEqual(['ecmwf_ifs']);
    });
});

describe('buildForecastProvenance', () => {
    it("model regional, després ICON, transició i ECMWF, des de l'hora actual", () => {
        const primary = (i: number) => (i < 6 ? ICON(i) : i < 8 ? BLEND(i) : ECMWF(i));
        const data = makeData({ n: 12, primary, icon: ICON, ecmwf: ECMWF, hdHours: [0, 1, 2, 3], source: 'AROME HD', currentHour: 1 });
        const p = buildForecastProvenance(data, 'AROME HD');
        expect(p.hdActive).toBe(true);
        expect(p.needsProbe).toBe(false);
        expect(p.segments.map(s => [s.kind, s.name, s.from.slice(11, 13), s.hours])).toEqual([
            ['hd', 'AROME HD', '01', 3],
            ['global', 'ICON', '04', 2],
            ['transition', null, '06', 2],
            ['global', 'ECMWF IFS 9 km', '08', 4]
        ]);
    });

    it("les hores d'un model que l'app no baixa queden per identificar fins que arriba la consulta", () => {
        const primary = (i: number) => (i < 5 ? OTHER(i) : i < 7 ? BLEND(i) : ECMWF(i));
        const data = makeData({ n: 10, primary, icon: ICON, ecmwf: ECMWF });
        // Sense la consulta, les hores del model desconegut i les de la transició no es distingeixen.
        const before = buildForecastProvenance(data, null);
        expect(before.needsProbe).toBe(true);
        expect(before.segments.map(s => [s.kind, s.hours])).toEqual([['unknown', 7], ['global', 3]]);

        const t = times(10);
        const probe = new Map(t.map((time, i) => [time, i < 5 ? ['meteofrance_seamless'] : i < 7 ? [] : ['ecmwf_ifs', 'dmi_seamless']]));
        const after = buildForecastProvenance(data, null, probe);
        expect(after.needsProbe).toBe(false);
        expect(after.segments.map(s => [s.kind, s.name, s.hours])).toEqual([
            ['global', 'Météo-France', 5],
            ['transition', null, 2],
            ['global', 'ECMWF IFS 9 km', 3]
        ]);
    });

    it('un model regional que toca al lloc però no ha donat dades no surt com a font', () => {
        const data = makeData({ n: 6, primary: ICON, icon: ICON });
        const p = buildForecastProvenance(data, 'AROME HD');
        expect(p.selectedHd).toBe('AROME HD');
        expect(p.hdActive).toBe(false);
        expect(p.segments).toEqual([expect.objectContaining({ kind: 'global', name: 'ICON', hours: 6 })]);
    });

    it("avisa de la barreja amb AIFS només si n'hi ha dades més enllà de les 72 h", () => {
        expect(buildForecastProvenance(makeData({ n: 100, primary: ICON, icon: ICON, aifs: true }), null).aifsBlend).toBe(true);
        expect(buildForecastProvenance(makeData({ n: 60, primary: ICON, icon: ICON, aifs: true }), null).aifsBlend).toBe(false);
    });

    it("compta les hores amb la mitjana d'ARPEGE, ICON i ECMWF, només des d'ara", () => {
        const data = makeData({ n: 100, primary: ICON, icon: ICON, currentHour: 20 });
        expect(buildForecastProvenance(data, null).arpegeBlendHours).toBe(0);
        (data.hourly as unknown as Record<string, unknown>)[ARPEGE_BLEND_KEY] = times(100).map((_, i) => (i >= 15 && i < 60 ? 1 : null));
        expect(buildForecastProvenance(data, null).arpegeBlendHours).toBe(40);
    });

    it('sense dades, cap tram', () => {
        expect(buildForecastProvenance(null, 'AROME HD')).toMatchObject({ segments: [], hdActive: false, needsProbe: false });
    });
});
