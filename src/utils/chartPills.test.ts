// src/utils/chartPills.test.ts
import { describe, it, expect } from 'vitest';
import { placeChartPills, estimatePillSize, monoTextRect, type ChartPoint, type PillSize, type PillSpot, type Rect } from './chartPills';

// Gràfic de 254 px d'ample i 260 d'alt (el de 320 px de pantalla): zona del gràfic de x = 6 a 218, base a y = 234.
const PLOT_RIGHT = 218;
const BASELINE = 234;
const SIZE: PillSize = { w: 101, h: 22 };

/** Corba d'una hora cada 9,2 px, des de x = 6. */
const curveOf = (ys: number[]): ChartPoint[] => ys.map((y, i) => ({ x: 6 + i * 9.2, y }));

const rectOf = (spot: PillSpot, size = SIZE): Rect => ({ l: spot.left - size.w / 2, r: spot.left + size.w / 2, t: spot.top, b: spot.top + size.h });
const overlaps = (a: Rect, b: Rect) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
/** La corba (també entre punts) passa per dins del rectangle. */
const crossesCurve = (r: Rect, curve: ChartPoint[]) => {
    for (let i = 0; i + 1 < curve.length; i++) {
        const [p, q] = [curve[i], curve[i + 1]];
        for (let k = 0; k <= 10; k++) {
            const x = p.x + ((q.x - p.x) * k) / 10;
            const y = p.y + ((q.y - p.y) * k) / 10;
            if (x > r.l && x < r.r && y > r.t && y < r.b) return true;
        }
    }
    return false;
};

describe('placeChartPills', () => {
    // Una vall i un pic ben separats: el cas de sempre.
    const VALLEY_PEAK = curveOf([110, 120, 130, 140, 155, 168, 176, 180, 176, 165, 150, 130, 110, 90, 70, 55, 48, 45, 48, 55, 70, 85, 95, 100]);

    it('amb lloc, la màxima va just a sobre del seu punt i la mínima just a sota, sense guia', () => {
        const high = { ...VALLEY_PEAK[17], size: SIZE };
        const low = { ...VALLEY_PEAK[7], size: SIZE };
        const { high: h, low: l } = placeChartPills({ plotRight: PLOT_RIGHT, baselineY: BASELINE, curve: VALLEY_PEAK, high, low, obstacles: [] });

        expect(h).toMatchObject({ left: high.x, top: high.y - 6 - SIZE.h, guide: null });
        expect(l).toMatchObject({ left: low.x, top: low.y + 9, guide: null });
    });

    it('no surten del gràfic: a l\'esquerra fins a la vora, a la dreta com a molt 10 px dins de l\'escala', () => {
        const curve = curveOf([50, ...Array(22).fill(120), 200]);
        const { high, low } = placeChartPills({
            plotRight: PLOT_RIGHT, baselineY: BASELINE, curve,
            high: { ...curve[0], size: SIZE }, low: { ...curve[23], size: SIZE }, obstacles: []
        });
        expect(rectOf(high!).l).toBeGreaterThanOrEqual(0);
        expect(rectOf(low!).r).toBeLessThanOrEqual(PLOT_RIGHT + 10);
    });

    it('Barcelona: la mínima a l\'última hora, amb el claudàtor al costat, ja no trepitja la màxima ni el nom del dia', () => {
        // Màxima a les 15 h a dalt de l'eix; mínima a l'última hora; claudàtor del desacord una hora abans, de dalt a baix.
        const curve = curveOf([104, 106, 105, 104, 104, 104, 104, 96, 90, 80, 70, 60, 52, 46, 44, 46, 52, 64, 80, 86, 90, 96, 100, 104]);
        const bracketX = curve[22].x - 9;
        const obstacles: Rect[] = [
            monoTextRect(curve[10].x + 5, 38, 'dg. 13', 11),
            { l: bracketX - 4, r: bracketX + 4, t: 58, b: 190 },
            { l: bracketX - 6 - 30, r: bracketX - 6, t: 116, b: 133 }
        ];
        const { high, low } = placeChartPills({
            plotRight: PLOT_RIGHT, baselineY: BASELINE, curve,
            high: { ...curve[14], size: SIZE }, low: { ...curve[23], size: SIZE }, obstacles
        });

        const hi = rectOf(high!);
        const lo = rectOf(low!);
        expect(overlaps(hi, lo)).toBe(false);
        for (const o of obstacles) {
            expect(overlaps(hi, o)).toBe(false);
            expect(overlaps(lo, o)).toBe(false);
        }
        expect(crossesCurve(lo, curve)).toBe(false);
        // Apartada del punt: hi porta la línia guia, que acaba a prop del punt.
        expect(low!.guide).not.toBeNull();
        expect(Math.hypot(low!.guide!.x2 - curve[23].x, low!.guide!.y2 - curve[23].y)).toBeCloseTo(6, 0);
    });

    it('Denver: si just a sobre de la màxima hi ha el nom del dia, la píndola no el tapa', () => {
        const curve = curveOf([60, 64, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 170, 160, 150, 140, 135, 132, 130, 132, 135, 140]);
        const dayLabel = monoTextRect(curve[3].x + 5, 38, 'ds. 12', 11);
        const { high } = placeChartPills({
            plotRight: PLOT_RIGHT, baselineY: BASELINE, curve,
            high: { ...curve[0], size: SIZE }, low: null, obstacles: [dayLabel]
        });
        expect(overlaps(rectOf(high!), dayLabel)).toBe(false);
        expect(crossesCurve(rectOf(high!), curve)).toBe(false);
    });

    it('Tòquio: la mínima no tapa la xifra del desacord que té al costat', () => {
        const curve = curveOf([90, 70, 60, 56, 60, 70, 84, 100, 116, 130, 142, 150, 158, 166, 172, 178, 182, 186, 180, 176, 178, 176, 170, 160]);
        const bracketX = curve[16].x;
        const spreadLabel: Rect = { l: bracketX + 6, r: bracketX + 6 + 30, t: 150, b: 167 };
        const obstacles: Rect[] = [{ l: bracketX - 4, r: bracketX + 4, t: 120, b: 190 }, spreadLabel];
        const { low } = placeChartPills({
            plotRight: PLOT_RIGHT, baselineY: BASELINE, curve,
            high: { ...curve[3], size: SIZE }, low: { ...curve[17], size: SIZE }, obstacles
        });
        for (const o of obstacles) expect(overlaps(rectOf(low!), o)).toBe(false);
        expect(crossesCurve(rectOf(low!), curve)).toBe(false);
    });

    it('Madrid a 320 px: la mínima va a sobre del seu punt (amb guia) i no a l\'altra banda del claudàtor', () => {
        // Les dades reals del gràfic (12/12/2026): mínima a les 7 h, la corba hi puja de pressa a la dreta i el claudàtor
        // del desacord és a les 10 h.
        const curve: ChartPoint[] = [
            [6, 126.9], [15.2, 135.8], [24.4, 147.7], [33.7, 151.3], [42.9, 151.7], [52.1, 158.4], [61.3, 140.7], [70.5, 133.1],
            [79.7, 120.6], [89, 104], [98.2, 101.9], [107.4, 87.4], [116.6, 77], [125.8, 69.7], [135, 68.6], [144.3, 75.9],
            [153.5, 85.2], [162.7, 88.7], [171.9, 99.8], [181.1, 104], [190.3, 110.6], [199.6, 121.2], [208.8, 124.9], [218, 125.3]
        ].map(([x, y]) => ({ x, y }));
        const obstacles: Rect[] = [
            { l: 213.8, r: 253.4, t: 29, b: 41 },        // «dg. 13»
            { l: 84.7, r: 92.7, t: 111.3, b: 187.2 },     // claudàtor
            { l: 94.7, r: 125.1, t: 141.2, b: 157.7 }     // «7,1°»
        ];
        const lowPoint = curve[5];
        const { high, low } = placeChartPills({
            plotRight: PLOT_RIGHT, baselineY: BASELINE, curve,
            high: { ...curve[14], size: { w: 107, h: 22.5 } }, low: { ...lowPoint, size: SIZE }, obstacles
        });

        const lo = rectOf(low!);
        expect(lo.b).toBeLessThan(lowPoint.y);            // a sobre
        expect(lo.l).toBeLessThan(lowPoint.x);            // a la mateixa columna que el punt
        expect(lo.r).toBeGreaterThan(lowPoint.x);
        expect(low!.guide).not.toBeNull();
        expect(overlaps(lo, rectOf(high!, { w: 107, h: 22.5 }))).toBe(false);
        for (const o of obstacles) expect(overlaps(lo, o)).toBe(false);
        expect(crossesCurve(lo, curve)).toBe(false);
    });
});

describe('estimatePillSize i monoTextRect', () => {
    it('la mida aproximada creix amb el text i fa l\'alçada d\'una píndola', () => {
        const short = estimatePillSize('High 8° · 14H');
        const long = estimatePillSize('Minimale -5° · 07H');
        expect(long.w).toBeGreaterThan(short.w);
        expect(short.h).toBe(22);
    });

    it('el text monoespaiat ocupa 0,6 em per lletra des de x, amb la base a y', () => {
        expect(monoTextRect(10, 38, 'dg. 13', 10)).toEqual({ l: 10, r: 46, t: 30, b: 40.5 });
    });
});
