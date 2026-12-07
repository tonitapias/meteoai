import { describe, it, expect } from 'vitest';
import { atPhrase, axisMarks, formatExcess, formatLaneRange, isSnowHour, isSnowLane, rangePhrase } from './hdDivergenceText';
import type { HdDivergence, HdHour } from '../../utils/hdDivergence';

const hour = (time: string): HdHour => ({
    time, isDay: false,
    dir: { hd: null, globals: null, compared: false, off: 0 },
    hd: { temp: 10, wind: 5, gust: 10, precip: 0 },
    globals: { temp: null, wind: null, gust: null, precip: null },
    excess: { temp: 0, wind: 0, gust: 0, precip: 0 },
    snow: 0,
});
// Dijous 3/12/2026 de 22 h a divendres a les 13 h.
const HOURS = Array.from({ length: 16 }, (_, i) => {
    const h = 22 + i;
    return hour(`2026-12-0${3 + Math.floor(h / 24)}T${String(h % 24).padStart(2, '0')}:00`);
});

describe('hdDivergenceText — temps', () => {
    it('una hora en frase, amb «a la 1 h» en català i en castellà', () => {
        expect(atPhrase(HOURS[3].time, 'ca')).toBe('divendres a la 1 h');
        expect(atPhrase(HOURS[0].time, 'ca')).toBe('dijous a les 22 h');
        expect(atPhrase(HOURS[3].time, 'es')).toBe('viernes a la 1 h');
        expect(atPhrase(HOURS[8].time, 'fr')).toBe('vendredi à 6 h');
        expect(atPhrase(HOURS[15].time, 'en')).toBe('Friday at 13:00');
    });

    it('l\'eix: «ara», el dia a la mitjanit i «12» al migdia', () => {
        expect(axisMarks(HOURS, 'ca')).toEqual([
            { index: 0, label: 'ara', strong: false },
            { index: 14, label: '12', strong: false },
        ]);
        const longer = Array.from({ length: 30 }, (_, i) => hour(`2026-12-0${3 + Math.floor((18 + i) / 24)}T${String((18 + i) % 24).padStart(2, '0')}:00`));
        expect(axisMarks(longer, 'ca').map(m => m.label)).toEqual(['ara', 'dv', '12']);
    });
});

describe('hdDivergenceText — xifres', () => {
    const ca = { lang: 'ca', unit: 'C' as const };
    it('marges i excessos amb signe menys tipogràfic i coma decimal', () => {
        expect(formatLaneRange('temp', { lo: -1.5, hi: 3.2 }, false, ca)).toBe('−1,5–3,2°');
        expect(formatLaneRange('gust', { lo: 8, hi: 27 }, false, ca)).toBe('8–27 km/h');
        expect(formatLaneRange('wind', { lo: 4.4, hi: 11.6 }, false, ca)).toBe('4–12 km/h');
        expect(formatLaneRange('precip', { lo: 0, hi: 0 }, false, ca)).toBe('0 mm');
        expect(formatExcess('temp', -2.5, false, ca)).toBe('−2,5°');
        expect(formatExcess('gust', 21, false, ca)).toBe('+21');
        expect(formatExcess('wind', -6.4, false, ca)).toBe('−6');
        expect(formatExcess('precip', 2, true, ca)).toBe('+1,4 cm');
    });

    // La frase de la targeta: «Els models globals, de 7 a 13 km/h.»
    it('el marge en frase, amb la unitat al final i les elisions del català («d\'1», «d\'11», però «de 7»)', () => {
        expect(rangePhrase('gust', { lo: 7, hi: 13 }, false, ca)).toBe('de 7 a 13 km/h');
        expect(rangePhrase('gust', { lo: 11, hi: 19 }, false, ca)).toBe("d'11 a 19 km/h");
        expect(rangePhrase('precip', { lo: 1.2, hi: 2.4 }, false, ca)).toBe("d'1,2 a 2,4 mm");
        expect(rangePhrase('temp', { lo: 15.2, hi: 15.6 }, false, ca)).toBe('de 15,2 a 15,6°');
        expect(rangePhrase('temp', { lo: -1.5, hi: 1 }, false, ca)).toBe('de −1,5 a 1,0°');
        expect(rangePhrase('gust', { lo: 12.2, hi: 11.8 }, false, ca)).toBe('12 km/h');
        expect(rangePhrase('gust', { lo: 7, hi: 13 }, false, { lang: 'es', unit: 'C' })).toBe('de 7 a 13 km/h');
        expect(rangePhrase('gust', { lo: 7, hi: 13 }, false, { lang: 'en', unit: 'C' })).toBe('7 to 13 km/h');
        expect(rangePhrase('gust', { lo: 7, hi: 13 }, false, { lang: 'fr', unit: 'C' })).toBe('de 7 à 13 km/h');
    });

    it('en °F, enters (i la diferència també en °F)', () => {
        const f = { lang: 'en', unit: 'F' as const };
        expect(formatLaneRange('temp', { lo: 9, hi: 11 }, false, f)).toBe('48–52°');
        expect(formatExcess('temp', 2.5, false, f)).toBe('+5°');
    });
});

describe('hdDivergenceText — pluja o neu', () => {
    const divergence = (hours: HdHour[]): HdDivergence => ({ hours, episodes: [], strong: false, copies: [] });
    const at = (snow: number, hd: number, globalsHi: number | null = null): HdHour => {
        const h = hour('2026-12-07T03:00');
        return { ...h, snow, hd: { ...h.hd, precip: hd }, globals: { ...h.globals, precip: globalsHi === null ? null : { lo: 0, hi: globalsHi } } };
    };

    it('una hora és de neu si el motor hi diu neu o aiguaneu, no per la temperatura', () => {
        expect(isSnowHour(at(1, 0))).toBe(true);
        expect(isSnowHour(at(0.5, 0))).toBe(true);
        // Sant Feliu Sasserra, 06/12/2026: −4 °C a l'ECMWF de nit, però la isoterma a 2.570 m: el motor hi diu pluja.
        expect(isSnowHour({ ...at(0, 0), hd: { ...at(0, 0).hd, temp: 1.5 }, globals: { ...at(0, 0).globals, temp: { lo: -3.9, hi: 3.6 } } })).toBe(false);
    });

    it('sense precipitació a cap model, la fila és de neu si la majoria de les hores hi nevaria', () => {
        expect(isSnowLane(divergence([at(1, 0), at(1, 0), at(0, 0)]))).toBe(true);
        // Nits fredes amb la cota molt amunt: només unes hores de neu, la fila és de pluja.
        expect(isSnowLane(divergence([at(1, 0), at(0, 0), at(0, 0)]))).toBe(false);
    });

    it('amb precipitació, mana el que cau més (com a precipKind): la neu ha de ser almenys la meitat de l\'aigua', () => {
        // Moltes hores de neu seca i la pluja a les hores de pluja: la fila és de pluja.
        expect(isSnowLane(divergence([at(1, 0), at(1, 0), at(1, 0), at(0, 2, 1.5)]))).toBe(false);
        // Neu a les hores en què en cau (també si només la donen els models globals).
        expect(isSnowLane(divergence([at(0, 0), at(0, 0), at(1, 0, 1.2), at(0, 0.3)]))).toBe(true);
        // Aiguaneu: la meitat de l'aigua és neu, i això ja la fa de neu.
        expect(isSnowLane(divergence([at(0.5, 1), at(0, 0)]))).toBe(true);
    });
});
