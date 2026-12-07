import { describe, it, expect } from 'vitest';
import {
    arcOf, arcSpan, buildHdDivergence, excessOutside, globalsCopyingHd, globalsWithData, hdWindowIndices, hoursInsideCount,
    outsideArc, HD_MAX_HOURS, HD_THRESHOLDS
} from './hdDivergence';
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import type { HourlyChartPoint } from './hourlyChartSeries';

const point = (i: number, v: Partial<HourlyChartPoint> = {}): HourlyChartPoint => ({
    time: `2026-12-0${3 + Math.floor((19 + i) / 24)}T${String((19 + i) % 24).padStart(2, '0')}:00`,
    temp: 10, rain: 0, precip: 0, wind: 5, gusts: 10, snowLevel: null, regional: false, isDay: ((19 + i) % 24) >= 8 && ((19 + i) % 24) < 19,
    ...v,
});

/** HD amb `n` hores regionals i els quatre globals; `over` canvia valors hora a hora. */
const build = (n: number, over: {
    hd?: (i: number) => Partial<HourlyChartPoint>;
    ecmwf?: (i: number) => Partial<HourlyChartPoint>;
    gfs?: (i: number) => Partial<HourlyChartPoint>;
    icon?: (i: number) => Partial<HourlyChartPoint>;
    aifs?: (i: number) => Partial<HourlyChartPoint>;
} = {}, total = n) => {
    const primary = Array.from({ length: total }, (_, i) => point(i, { regional: i < n, ...over.hd?.(i) }));
    const model = (f?: (i: number) => Partial<HourlyChartPoint>, base: Partial<HourlyChartPoint> = {}) =>
        Array.from({ length: total }, (_, i) => point(i, { ...base, ...f?.(i) }));
    return {
        primary,
        comparison: {
            ecmwf: model(over.ecmwf, { temp: 9, gusts: 8 }),
            gfs: model(over.gfs, { temp: 11, gusts: 12 }),
            // Amb el vent de l'HD, tindria les seves tres xifres i seria una còpia de l'HD (globalsCopyingHd).
            icon: model(over.icon, { temp: 10, gusts: 10, wind: 6 }),
            aifs: model(over.aifs, { temp: 10, gusts: null as unknown as number }),
        },
    };
};

describe('excessOutside', () => {
    const range = { lo: 9, hi: 11 };
    it('dins del marge, o fora per menys del llindar, és 0', () => {
        expect(excessOutside(10, range, 1)).toBe(0);
        expect(excessOutside(11.9, range, 1)).toBe(0);
        expect(excessOutside(8.1, range, 1)).toBe(0);
    });
    it('per sobre del més alt: positiu; per sota del més baix: negatiu (mesurat des de la vora)', () => {
        expect(excessOutside(12, range, 1)).toBe(1);
        expect(excessOutside(6.5, range, 1)).toBe(-2.5);
    });
    it('sense dada o sense marge, 0', () => {
        expect(excessOutside(null, range, 1)).toBe(0);
        expect(excessOutside(20, null, 1)).toBe(0);
    });
});

describe('buildHdDivergence', () => {
    it('sense model regional a l\'hora d\'ara, o sense globals, no hi ha comparació', () => {
        const { primary, comparison } = build(0, {}, 10);
        expect(buildHdDivergence(primary, comparison)).toBeNull();
        expect(buildHdDivergence(build(10).primary, null)).toBeNull();
        expect(buildHdDivergence([], build(10).comparison)).toBeNull();
    });

    it('la finestra s\'acaba on s\'acaba el model regional (la resta és global)', () => {
        const { primary, comparison } = build(30, {}, 48);
        expect(buildHdDivergence(primary, comparison)!.hours).toHaveLength(30);
    });

    it('marge = del més baix al més alt dels globals amb dada; amb menys de dos, cap marge', () => {
        const { primary, comparison } = build(3, { ecmwf: i => (i === 2 ? { gusts: null as unknown as number } : {}), gfs: i => (i === 2 ? { gusts: null as unknown as number } : {}) });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.hours[0].globals.temp).toEqual({ lo: 9, hi: 11 });
        expect(d.hours[0].globals.gust).toEqual({ lo: 8, hi: 12 }); // AIFS no té ratxa
        expect(d.hours[2].globals.gust).toBeNull(); // només en queda l'ICON
        expect(d.hours[2].excess.gust).toBe(0);
    });

    // Tortosa, 3/12/2026: ratxes de 21 a 38 km/h a l'HD amb els globals per sota de 27.
    it('un episodi de ratxa per sobre de tots els globals: tram, pic, valors i marge', () => {
        const hdGusts = [10, 25, 33, 38, 12];
        const { primary, comparison } = build(5, {
            hd: i => ({ gusts: hdGusts[i] }),
            gfs: i => ({ gusts: [12, 14, 12, 27, 12][i] }),
        });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.episodes).toHaveLength(1);
        const e = d.episodes[0];
        expect(e).toMatchObject({ lane: 'gust', sign: 1, start: 1, end: 3, peak: 2, peakExcess: 21 });
        expect(e.hdRange).toEqual({ lo: 25, hi: 38 });
        expect(e.globalRange).toEqual({ lo: 8, hi: 27 });
        expect(d.strong).toBe(true);
    });

    // Puigcerdà, 3/12/2026: nits més fredes que el més fred dels globals.
    it('un episodi de fred (per sota del més baix) i un de calor són dos episodis diferents, encara que es toquin', () => {
        const { primary, comparison } = build(4, { hd: i => ({ temp: [6.5, 7, 13, 13.5][i] }) });
        const d = buildHdDivergence(primary, comparison)!;
        const temp = d.episodes.filter(e => e.lane === 'temp').sort((a, b) => a.start - b.start);
        expect(temp.map(e => [e.sign, e.start, e.end, e.peakExcess])).toEqual([[-1, 0, 1, -2.5], [1, 2, 3, 2.5]]);
    });

    it('per sota d\'1,5 vegades el llindar no hi ha cap episodi clar', () => {
        const { primary, comparison } = build(3, { hd: i => ({ temp: i === 1 ? 12.2 : 10 }) });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.episodes).toHaveLength(1);
        expect(d.episodes[0].peakExcess).toBeLessThan(HD_THRESHOLDS.temp * 1.5);
        expect(d.strong).toBe(false);
    });

    it('pluja: compta si l\'HD en dona mig mm més que el que més en dona, o mig mm menys que el que menys', () => {
        const { primary, comparison } = build(3, {
            hd: i => ({ precip: [1.2, 0, 0.3][i] }),
            ecmwf: i => ({ precip: [0, 1, 0][i] }), gfs: i => ({ precip: [0.1, 0.8, 0][i] }),
            icon: i => ({ precip: [0, 1.4, 0][i] }), aifs: i => ({ precip: [0, 0.6, 0][i] }),
        });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.hours.map(h => h.excess.precip)).toEqual([1.1, -0.6, 0]);
    });

    it('els episodis van de més a menys importants: com més se n\'allunyen i més duren', () => {
        const { primary, comparison } = build(6, {
            hd: i => ({ temp: [12.5, 10, 10, 10, 10, 10][i], gusts: [10, 10, 30, 31, 32, 10][i] }),
        });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.episodes.map(e => e.lane)).toEqual(['gust', 'temp']);
    });

    // El vent mitjà i la ratxa són magnituds diferents: l'HD pot donar més vent sostingut sense que la ratxa en surti.
    it('el vent mitjà és un carril propi, amb el seu llindar (5 km/h), separat de la ratxa', () => {
        const { primary, comparison } = build(4, {
            hd: i => ({ wind: [12, 22, 24, 13][i], gusts: 11 }),
            ecmwf: () => ({ wind: 9 }), gfs: () => ({ wind: 14 }), icon: () => ({ wind: 12 }), aifs: () => ({ wind: 11 }),
        });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.hours[1].globals.wind).toEqual({ lo: 9, hi: 14 });
        expect(d.hours.map(h => h.excess.wind)).toEqual([0, 8, 10, 0]);
        expect(d.hours.every(h => h.excess.gust === 0)).toBe(true);
        expect(d.episodes).toHaveLength(1);
        expect(d.episodes[0]).toMatchObject({ lane: 'wind', sign: 1, start: 1, end: 2, peak: 2, peakExcess: 10 });
        expect(d.strong).toBe(true);
    });

    // Tortosa, 3/12/2026: «12 km/h · globals 5–7 km/h» sense ressaltar (11,8 contra 7,1) i, a l'hora del costat, les
    // mateixes xifres amb +5. Es compara amb el que es llegeix.
    it('compara les xifres que es veuen: km/h enters i dècimes de grau', () => {
        const { primary, comparison } = build(2, {
            hd: i => ({ wind: 11.8, temp: i === 0 ? 12.04 : 10 }),
            ecmwf: () => ({ wind: 7.1 }), gfs: () => ({ wind: 5.2 }),
        });
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.hours[0].hd.wind).toBe(12);
        expect(d.hours[0].globals.wind).toEqual({ lo: 5, hi: 7 });
        expect(d.hours[0].excess.wind).toBe(5);
        expect(d.hours[0].hd.temp).toBe(12);
        expect(d.hours[0].excess.temp).toBe(1);
    });

    it('compta les hores dins del marge en totes les magnituds', () => {
        const { primary, comparison } = build(5, { hd: i => ({ temp: i === 0 ? 15 : 10, gusts: i === 1 ? 40 : 10, wind: i === 2 ? 20 : 5 }) });
        expect(hoursInsideCount(buildHdDivergence(primary, comparison)!)).toBe(2);
    });

    // La part de neu de cada hora és la del motor a la línia principal (pesos d'engineSnowfall.ts), no la temperatura.
    it('la neu de cada hora surt del tipus de precipitació del motor: neu i inversió 1, aiguaneu 0,5, pluja 0', () => {
        const types = ['snow', 'inversion', 'sleet', 'rain', null, undefined] as const;
        const { primary, comparison } = build(6, { hd: i => ({ temp: 0, precipType: types[i] }) });
        expect(buildHdDivergence(primary, comparison)!.hours.map(h => h.snow)).toEqual([1, 1, 0.5, 0, 0, 0]);
    });
});

// Nova York, 07/12/2026: `gfs_seamless` és l'HRRR en 44 de les 47 hores de la finestra (a les 3 últimes ja és el GFS).
// Amb ell dins del marge, l'HRRR no en podia sortir: «el mateix que els models globals» amb 0 hores fora.
describe('un global que és el mateix model regional', () => {
    const hdTemp = (i: number) => 14 + (i % 4);
    const copy = (n: number, tail: number) => build(n, {
        hd: i => ({ temp: hdTemp(i), wind: 8, gusts: 20 }),
        gfs: i => (i < n - tail ? { temp: hdTemp(i), wind: 8, gusts: 20 } : { temp: 11, wind: 9, gusts: 15 }),
    });

    it("es detecta encara que les últimes hores ja no coincideixin, i no compta al marge", () => {
        const { primary, comparison } = copy(10, 3);
        expect(globalsCopyingHd(primary, comparison)).toEqual(['gfs']);
        const d = buildHdDivergence(primary, comparison)!;
        expect(d.copies).toEqual(['gfs']);
        // Sense el GFS, el marge és el dels altres tres (9-10 °C) i l'HRRR, de 14 a 17 °C, en surt.
        expect(d.hours[0].globals.temp).toEqual({ lo: 9, hi: 10 });
        expect(d.hours.every(h => h.excess.temp > 0)).toBe(true);
        expect(d.hours[9].globals.gust).toEqual({ lo: 8, hi: 10 });
    });

    it('surt també de la llegenda i dels gràfics de «Compara els models»', () => {
        const { primary, comparison } = copy(10, 3);
        const d = buildHdDivergence(primary, comparison)!;
        expect(globalsWithData(d, { primary, comparison })).toEqual(['ecmwf', 'icon', 'aifs']);
    });

    it('coincidir en menys de la meitat de les hores, o en una magnitud sola, no el fa còpia', () => {
        const few = build(10, {
            hd: i => ({ temp: hdTemp(i), wind: 8, gusts: 20 }),
            gfs: i => (i < 4 ? { temp: hdTemp(i), wind: 8, gusts: 20 } : { temp: 11 }),
        });
        expect(globalsCopyingHd(few.primary, few.comparison)).toEqual([]);
        const tempOnly = build(10, { hd: i => ({ temp: hdTemp(i) }), gfs: i => ({ temp: hdTemp(i) }) });
        expect(buildHdDivergence(tempOnly.primary, tempOnly.comparison)!.copies).toEqual([]);
    });

    it('sense ratxa (AIFS) o amb menys de tres hores per comparar, no es decideix res', () => {
        const noGust = build(6, { hd: () => ({ temp: 10, wind: 5 }), aifs: () => ({ temp: 10, wind: 5 }) });
        expect(globalsCopyingHd(noGust.primary, noGust.comparison)).not.toContain('aifs');
        const short = copy(2, 0);
        expect(globalsCopyingHd(short.primary, short.comparison)).toEqual([]);
    });
});

describe('direcció del vent', () => {
    it("l'arc dels globals és el més petit que les cobreix, també passant pel nord", () => {
        expect(arcOf([350, 10])).toEqual({ from: 350, to: 10 });
        expect(arcSpan(arcOf([350, 10])!)).toBe(20);
        expect(arcOf([300, 300])).toEqual({ from: 300, to: 300 });
        expect(arcOf([90, 180, 270])).toEqual({ from: 90, to: 270 });
        expect(arcOf([200])).toBeNull();
    });

    it("quant en queda fora: 0 a dins, i fins a la vora més propera a fora", () => {
        const arc = { from: 350, to: 10 };
        expect(outsideArc(0, arc)).toBe(0);
        expect(outsideArc(45, arc)).toBe(35);
        expect(outsideArc(300, arc)).toBe(50);
    });

    // Tortosa, 5/12/2026 a les 8 h: l'HD dona vent del N amb 18 km/h i els globals, del NO.
    it("es compara només amb vent de 10 km/h o més, a l'HD i a dos globals; amb menys, no compta", () => {
        const { primary, comparison } = build(2, {
            hd: i => ({ windDir: 10, wind: i === 0 ? 18 : 6 }),
            ecmwf: () => ({ windDir: 300, wind: 12 }), gfs: () => ({ windDir: 320, wind: 14 }),
            icon: () => ({ windDir: 100, wind: 3 }), aifs: () => ({ windDir: 310, wind: 11 }),
        });
        const d = buildHdDivergence(primary, comparison)!;
        // L'ICON, amb 3 km/h, no entra a l'arc: la seva direcció és gairebé soroll.
        expect(d.hours[0].dir).toEqual({ hd: 10, globals: { from: 300, to: 320 }, compared: true, off: 50 });
        // Amb 6 km/h a l'HD no es compara, i l'arc és el de tots els globals amb direcció.
        expect(d.hours[1].dir.compared).toBe(false);
        expect(d.hours[1].dir.off).toBe(0);
        expect(d.hours[1].dir.globals).toEqual({ from: 300, to: 100 });
    });

    it('si gira menys de 45° no compta', () => {
        const { primary, comparison } = build(1, {
            hd: () => ({ windDir: 340, wind: 20 }),
            ecmwf: () => ({ windDir: 300, wind: 12 }), gfs: () => ({ windDir: 310, wind: 14 }),
        });
        expect(buildHdDivergence(primary, comparison)!.hours[0].dir.off).toBe(0);
    });
});

describe('hdWindowIndices', () => {
    const times = ['2026-12-03T18:00', '2026-12-03T19:00', '2026-12-03T20:00', '2026-12-03T21:00', '2026-12-03T22:00'];
    const hourly = (flags: Array<number | null>) => ({ time: times, [REGIONAL_TEMP_FLAG_KEY]: flags });

    it("d'ara (l'hora de current.time) fins a l'última hora seguida del model regional", () => {
        expect(hdWindowIndices(hourly([1, 1, 1, null, 1]), '2026-12-03T19:15')).toEqual([1, 2]);
    });

    it("buit si l'hora d'ara no ve del regional, si no hi és o si no hi ha marques", () => {
        expect(hdWindowIndices(hourly([1, null, 1, 1, 1]), '2026-12-03T19:00')).toEqual([]);
        expect(hdWindowIndices(hourly([1, 1, 1, 1, 1]), '2026-12-04T19:00')).toEqual([]);
        expect(hdWindowIndices({ time: times }, '2026-12-03T19:00')).toEqual([]);
        expect(hdWindowIndices(undefined, '2026-12-03T19:00')).toEqual([]);
    });

    it('no passa de HD_MAX_HOURS encara que les marques continuïn', () => {
        const many = Array.from({ length: 100 }, (_, i) => `2026-12-${String(3 + Math.floor(i / 24)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00`);
        expect(hdWindowIndices({ time: many, [REGIONAL_TEMP_FLAG_KEY]: many.map(() => 1) }, many[0])).toHaveLength(HD_MAX_HOURS);
    });
});
