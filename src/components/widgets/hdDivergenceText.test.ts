import { describe, it, expect } from 'vitest';
import { atPhrase, axisMarks, formatExcess, formatLaneRange, spanLabel, spanPhrase } from './hdDivergenceText';
import type { HdHour } from '../../utils/hdDivergence';

const hour = (time: string): HdHour => ({
    time, isDay: false,
    dir: { hd: null, globals: null, compared: false, off: 0 },
    hd: { temp: 10, wind: 5, gust: 10, precip: 0 },
    globals: { temp: null, wind: null, gust: null, precip: null },
    excess: { temp: 0, wind: 0, gust: 0, precip: 0 },
});
// Dijous 3/12/2026 de 22 h a divendres a les 13 h.
const HOURS = Array.from({ length: 16 }, (_, i) => {
    const h = 22 + i;
    return hour(`2026-12-0${3 + Math.floor(h / 24)}T${String(h % 24).padStart(2, '0')}:00`);
});

describe('hdDivergenceText — temps', () => {
    it('trams curts: una hora, el mateix dia o travessant la mitjanit', () => {
        expect(spanLabel(HOURS, 0, 0, 'ca')).toBe('dj 22 h');
        expect(spanLabel(HOURS, 8, 13, 'ca')).toBe('dv 06 → 11 h');
        expect(spanLabel(HOURS, 0, 15, 'ca')).toBe('dj 22 h\n→ dv 13 h');
        expect(spanLabel(HOURS, 8, 13, 'en')).toBe('Fri 06:00 → 11:00');
    });

    it('en frase, amb les elisions del català («a la 1 h», «d\'1», «d\'11») i el castellà («a la 1 h»)', () => {
        expect(spanPhrase(HOURS, 3, 3, 'ca')).toBe('divendres a la 1 h');
        expect(spanPhrase(HOURS, 3, 6, 'ca')).toBe("divendres d'1 a 4 h");
        expect(spanPhrase(HOURS, 13, 15, 'ca')).toBe("divendres d'11 a 13 h");
        expect(spanPhrase(HOURS, 0, 15, 'ca')).toBe('de dijous a les 22 h a divendres a les 13 h');
        expect(spanPhrase(HOURS, 0, 3, 'es')).toBe('del jueves a las 22 h al viernes a la 1 h');
        expect(spanPhrase(HOURS, 8, 13, 'fr')).toBe('vendredi de 6 h à 11 h');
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

    it('en °F, enters (i la diferència també en °F)', () => {
        const f = { lang: 'en', unit: 'F' as const };
        expect(formatLaneRange('temp', { lo: 9, hi: 11 }, false, f)).toBe('48–52°');
        expect(formatExcess('temp', 2.5, false, f)).toBe('+5°');
    });
});
