// src/components/widgets/ConsensusWidget.test.tsx
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { ConsensusWidget } from './ConsensusWidget';
import { buildHdDivergence, type HdDivergence } from '../../utils/hdDivergence';
import type { ChartModelKey, HourlyChartPoint, HourlyChartSeries } from '../../utils/hourlyChartSeries';
import type { WeatherUnit } from '../../utils/formatters';

// Dijous 3/12/2026 a les 19 h i les hores següents.
const timeAt = (i: number) => {
    const h = 19 + i;
    return `2026-12-0${3 + Math.floor(h / 24)}T${String(h % 24).padStart(2, '0')}:00`;
};
const point = (i: number, v: Partial<HourlyChartPoint> = {}): HourlyChartPoint => ({
    time: timeAt(i), temp: 10, rain: 0, precip: 0, wind: 5, gusts: 12, snowLevel: null, regional: false, isDay: false, ...v,
});

type Over = Partial<Record<'hd' | ChartModelKey, (i: number) => Partial<HourlyChartPoint>>>;
const build = (n: number, over: Over = {}): { divergence: HdDivergence; series: HourlyChartSeries } => {
    const primary = Array.from({ length: n }, (_, i) => point(i, { regional: true, ...over.hd?.(i) }));
    const model = (key: ChartModelKey, base: Partial<HourlyChartPoint>) =>
        Array.from({ length: n }, (_, i) => point(i, { ...base, ...over[key]?.(i) }));
    const comparison = {
        ecmwf: model('ecmwf', { temp: 9, gusts: 8 }),
        gfs: model('gfs', { temp: 11, gusts: 12 }),
        icon: model('icon', { temp: 10, gusts: 10 }),
        aifs: model('aifs', { temp: 10, gusts: null as unknown as number }),
    };
    return { divergence: buildHdDivergence(primary, comparison)!, series: { primary, comparison } };
};

// Tortosa, 3/12/2026: ratxes de l'AROME HD per sobre de tots els globals durant unes hores; la resta, dins del marge.
const GUSTS = build(10, {
    hd: i => ({ gusts: [12, 25, 33, 38, 30, 12, 12, 12, 12, 12][i] }),
    gfs: i => ({ gusts: [12, 14, 12, 27, 20, 12, 12, 12, 12, 12][i] }),
});
// Pas de la Casa: fred per sota de tots els globals i una hora amb més precipitació (neu).
const COLD = build(8, {
    hd: i => ({ temp: -3, precip: i === 2 ? 2 : 0 }),
    ecmwf: i => ({ temp: 0, precip: i === 2 ? 0.5 : 0 }),
    gfs: () => ({ temp: 2 }), icon: () => ({ temp: 1 }), aifs: () => ({ temp: 1 }),
});
// La mateixa neu de més, amb la temperatura dins del marge: la neu fa el titular (el motor hi diu neu).
const SNOW = build(8, {
    hd: i => ({ temp: 0, precip: i === 2 ? 2 : 0, precipType: 'snow' }),
    ecmwf: i => ({ temp: 0, precip: i === 2 ? 0.5 : 0 }),
    gfs: () => ({ temp: 0 }), icon: () => ({ temp: 0 }), aifs: () => ({ temp: 0 }),
});
// Sant Feliu Sasserra (613 m), 06/12/2026: nits a 1-2 °C (l'ECMWF a −4 °C) amb la isoterma 0 °C a 2.570 m. El motor hi
// diu pluja, i a les 21 h l'AROME HD en dona més que els globals.
const COLD_NIGHT_RAIN = build(8, {
    hd: i => ({ temp: 1.5, precip: i === 2 ? 2 : 0, precipType: 'rain' }),
    ecmwf: i => ({ temp: -3.9, precip: i === 2 ? 0.5 : 0 }),
    gfs: () => ({ temp: 3.6 }), icon: () => ({ temp: 0.8 }), aifs: () => ({ temp: 0.3 }),
});
const CALM = build(6);
// Una sola hora 1,2° per sobre: diferència petita (per sota d'1,5 vegades el llindar), no fa titular.
const WEAK = build(6, { hd: i => ({ temp: i === 2 ? 12.2 : 10 }) });
// Més alta a la tarda i més baixa al vespre: les dues coses, en moments diferents.
const BOTH = build(6, { hd: i => ({ temp: [10, 13, 13, 7, 7, 10][i] }) });
// Al revés: els quatre models globals donen pluja a les 21 h i l'AROME HD gairebé gens.
const DRY = build(6, {
    hd: i => ({ precip: i === 2 ? 0.1 : 0 }),
    ecmwf: i => ({ precip: i === 2 ? 1.2 : 0 }), gfs: i => ({ precip: i === 2 ? 2.4 : 0 }),
    icon: i => ({ precip: i === 2 ? 1.5 : 0 }), aifs: i => ({ precip: i === 2 ? 1.8 : 0 }),
});
// Empordà amb tramuntana: més vent sostingut que tots els globals, i les ratxes dins del marge. L'HD el fa venir del N
// (20°) i els dos globals amb vent de debò, del NO (300° i 320°).
const WIND = build(6, {
    hd: i => ({ wind: [6, 18, 24, 21, 6, 6][i], windDir: 20 }),
    ecmwf: () => ({ wind: 8, windDir: 250 }), gfs: () => ({ wind: 12, windDir: 300 }), icon: () => ({ wind: 11, windDir: 320 }),
});

const card = (data = GUSTS, lang = 'ca', unit: WeatherUnit = 'C') => (
    <ConsensusWidget divergence={data.divergence} series={data.series} lang={lang} unit={unit} regionalModelLabel="AROME HD" resolutionKm={1.5} />
);

// Dins del tauler, algun contenidor amb transform crea un context d'apilament propi: un modal fix que hi queda a dins no
// pot pujar per sobre de la capçalera de la pàgina (z-50).
const renderInTransformedDashboard = (data = GUSTS) => render(
    <div data-testid="tauler" style={{ transform: 'translateZ(0)' }}>{card(data)}</div>
);

const headline = () => screen.getByRole('heading', { level: 2 }).textContent;
const sub = () => screen.getByRole('heading', { level: 2 }).nextElementSibling!.textContent;
const row = (name: RegExp | string) => screen.getByRole('button', { name });

afterEach(() => { cleanup(); document.body.style.overflow = ''; });

describe('ConsensusWidget — la resposta', () => {
    it('titular sense xifres i una frase amb una hora: la xifra de l\'HD i el marge dels models globals', () => {
        renderInTransformedDashboard();
        expect(headline()).toBe('AROME HD hi veu ratxes més fortes que els models globals');
        // L'hora on més se n'allunya (les 21 h: 33 contra 8–12, +21), no els extrems de tot el tram.
        expect(sub()).toBe('Dijous a les 21 h: 33 km/h. Els models globals, de 8 a 12 km/h.');
        expect(screen.getByText(/Alta resolució · AROME HD/).textContent).toBe('Alta resolució · AROME HD 1,5 km');
        expect(screen.getByText('fins dv 04 h')).toBeTruthy();
    });

    it('el vent mitjà fa el seu titular, separat de les ratxes', () => {
        render(card(WIND));
        expect(headline()).toBe('AROME HD hi veu vent més fort que els models globals');
        expect(sub()).toBe('Dijous a les 21 h: 24 km/h. Els models globals, de 5 a 12 km/h.');
    });

    // Al revés també compta: si els quatre models globals en donen més, la targeta ho diu igual.
    it('al revés: menys pluja que els models globals, amb «d\'1,2»', () => {
        render(card(DRY));
        expect(headline()).toBe('AROME HD hi veu menys pluja que els models globals');
        expect(sub()).toBe("Dijous a les 21 h: 0,1 mm. Els models globals, d'1,2 a 2,4 mm.");
        const rain = row('Pluja hora a hora: menys que els models globals');
        // «Menys pluja» és blava com «més pluja»: abans, gris clar, es confonia amb «igual».
        expect(within(rain).getByText('menys').className).toContain('text-blue-300');
    });

    // Una diferència entre models no és el temps que fa: a −3° no es pot dir «més fred», ni «més calor» a 2°.
    it('la temperatura és «més baixa» (mai «més fred»), i en °F amb enters', () => {
        const { unmount } = render(card(COLD));
        expect(headline()).toBe('AROME HD hi veu temperatures més baixes que els models globals');
        expect(sub()).toBe('Dijous a les 19 h: −3,0°. Els models globals, de 0,0 a 2,0°.');
        expect(row('Temperatura hora a hora: més baixa que els models globals')).toBeTruthy();
        unmount();
        render(card(COLD, 'en', 'F'));
        expect(headline()).toBe('AROME HD sees lower temperatures than the global models');
        expect(sub()).toBe('Thursday at 19:00: 27°. The global models: 32 to 36°.');
    });

    // Pas de la Casa, 23/11/2026: la fila deia «Neu» amb «0 mm · Global 0 mm». Amb fred, la precipitació és neu en cm.
    it('amb fred, la fila i la frase diuen neu, en cm (els mm d\'aigua × 0,7)', () => {
        const { container } = render(card(SNOW));
        expect(headline()).toBe('AROME HD hi veu més neu que els models globals');
        expect(sub()).toMatch(/^Dijous a les 21 h: 1,4 cm\. Els models globals, de 0 a 0,\d cm\.$/);
        expect(row('Neu hora a hora: més que els models globals')).toBeTruthy();
        expect(container.textContent).not.toMatch(/\d mm/);
    });

    // Abans, 2 °C o menys al regional o al global més fred ja deien «Neu» i cm, encara que la cota fos a 2.000 m més amunt.
    it('amb nits fredes però la cota molt per sobre, és pluja en mm (la regla de la neu del motor, no la temperatura)', () => {
        const { container } = render(card(COLD_NIGHT_RAIN));
        expect(headline()).toBe('AROME HD hi veu més pluja que els models globals');
        expect(sub()).toBe('Dijous a les 21 h: 2 mm. Els models globals, de 0 a 0,5 mm.');
        expect(row('Pluja hora a hora: més que els models globals')).toBeTruthy();
        expect(container.textContent).not.toMatch(/\bNeu\b|\d cm/);
    });

    it('quan coincideixen, ho diu, totes les files diuen «igual» i no hi ha franges', () => {
        const { container } = render(card(CALM));
        expect(headline()).toBe('AROME HD diu el mateix que els models globals');
        expect(sub()).toBe("D'ara fins divendres a les 0 h, cap diferència clara.");
        expect(screen.getAllByText('igual')).toHaveLength(4);
        expect(screen.queryByText('ara')).toBeNull();
        expect(container.textContent).not.toMatch(/km\/h|mm|°/);
    });

    it('amb només diferències petites: «gairebé el mateix» i «gairebé igual», sense franja', () => {
        render(card(WEAK));
        expect(headline()).toBe('AROME HD diu gairebé el mateix que els models globals');
        expect(row('Temperatura hora a hora: gairebé igual que els models globals')).toBeTruthy();
        expect(screen.queryByText('ara')).toBeNull();
    });
});

describe('ConsensusWidget — les quatre files', () => {
    it('una fila de 56 px per magnitud, amb la paraula que la compara amb els models globals', () => {
        renderInTransformedDashboard();
        const gust = row('Ratxes hora a hora: més fortes que els models globals');
        expect(gust.className).toContain('min-h-[56px]');
        expect(within(gust).getByText('més fortes')).toBeTruthy();
        expect(row('Temperatura hora a hora: igual que els models globals')).toBeTruthy();
        expect(row('Vent hora a hora: igual que els models globals')).toBeTruthy();
        expect(row('Pluja hora a hora: igual que els models globals')).toBeTruthy();
    });

    it('la franja (quan) només a les files amb diferència clara, i l\'eix a sobre', () => {
        renderInTransformedDashboard();
        const strip = (name: string) => row(new RegExp(`^${name} hora a hora`)).querySelectorAll('span[style]').length;
        expect(strip('Ratxes')).toBe(10);
        expect(strip('Temperatura')).toBe(0);
        expect(screen.getByText('ara')).toBeTruthy();
    });

    it('si és més alta unes hores i més baixa unes altres, ho diu tot', () => {
        render(card(BOTH));
        expect(row('Temperatura hora a hora: més alta i més baixa que els models globals')).toBeTruthy();
    });

    it.each(['ca', 'es', 'en', 'fr'] as const)('en %s, cap clau sense omplir, titular sense xifres i «models globals» sencer', lang => {
        for (const data of [GUSTS, COLD, SNOW, COLD_NIGHT_RAIN, CALM, WEAK, BOTH, DRY, WIND]) {
            const { container, unmount } = render(card(data, lang));
            expect(container.textContent).not.toMatch(/[{}]|\bGLO\b|\bLOC\b|Δ|best_match|més calor|més fred|més ratxa|\bels globals|\blos globales/);
            expect(headline()!.length).toBeGreaterThan(10);
            expect(headline()).not.toMatch(/\d/);
            unmount();
        }
    });
});

describe('ConsensusWidget — detalls fora del tauler', () => {
    it('«Compara els models» és un botó gran que diu què hi ha a dins', () => {
        renderInTransformedDashboard();
        const button = screen.getByRole('button', { name: 'Compara els models' });
        expect(button.className).toContain('min-h-[58px]');
        expect(document.getElementById(button.getAttribute('aria-describedby')!)!.textContent).toBe('AROME HD i els 4 models globals, en gràfics');
    });

    it('«Compara els models» es pinta a document.body, és un diàleg amb el focus a dins i bloqueja el scroll', () => {
        renderInTransformedDashboard();
        fireEvent.click(screen.getByRole('button', { name: 'Compara els models' }));

        const dialog = screen.getByRole('dialog', { name: 'Compara els models' });
        expect(screen.getByTestId('tauler').contains(dialog)).toBe(false);
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(dialog.contains(document.activeElement)).toBe(true);
        expect(document.body.style.overflow).toBe('hidden');
    });

    it('en tancar-lo (Esc), desapareix i el scroll torna', () => {
        renderInTransformedDashboard();
        fireEvent.click(screen.getByRole('button', { name: 'Compara els models' }));
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.body.style.overflow).toBe('');
    });

    it('el comparador mostra els quatre gràfics (vent i ratxes per separat) i, amb les fletxes, llegeix una altra hora a tots alhora', () => {
        renderInTransformedDashboard();
        fireEvent.click(screen.getByRole('button', { name: 'Compara els models' }));
        const dialog = screen.getByRole('dialog');
        const charts = within(dialog).getAllByRole('img');
        expect(charts).toHaveLength(4);
        expect(dialog.textContent).toContain('ara · dj 19 h');
        expect(dialog.textContent).not.toContain('GLOBAL');

        fireEvent.keyDown(charts[1], { key: 'ArrowRight' });
        fireEvent.keyDown(charts[1], { key: 'ArrowRight' });
        expect(dialog.textContent).toContain('dj 21 h');
        expect(dialog.textContent).toContain('AROME HD 33 km/h');
    });

    it('una fila obre el detall hora a hora a la seva magnitud, a l\'hora de la frase', () => {
        renderInTransformedDashboard();
        fireEvent.click(row(/^Ratxes hora a hora/));
        const dialog = screen.getByRole('dialog', { name: 'Ratxes' });
        expect(screen.getByTestId('tauler').contains(dialog)).toBe(false);
        expect(within(dialog).getByRole('tab', { name: /Ratxes/ }).getAttribute('aria-selected')).toBe('true');
        expect(dialog.querySelector('[data-hour="2"]')!.textContent).toContain('33 km/h+21');
    });

    it("al detall «Vent», cada hora diu d'on ve el vent a l'HD i als globals", () => {
        render(card(WIND));
        fireEvent.click(row(/^Vent hora a hora/));
        const dialog = screen.getByRole('dialog', { name: 'Vent' });
        expect(dialog.textContent).toContain("Direcció d'on ve el vent: a dalt AROME HD, a sota els models globals");
        // A les 21 h, amb vent: N contra NO (de color). A les 19 h, amb 6 km/h, no es compara i els globals van d'O a NO.
        const windy = dialog.querySelector('[data-hour="2"]')!;
        expect(windy.textContent).toContain('NNO24 km/h');
        expect(windy.querySelector('.text-teal-300')!.textContent).toBe('N');
        const calm = dialog.querySelector('[data-hour="0"]')!;
        expect(calm.textContent).toContain('O–NO');
        expect(calm.querySelector('.text-teal-300')).toBeNull();
        // Les altres pestanyes no hi porten la direcció.
        fireEvent.click(within(dialog).getByRole('tab', { name: /Ratxes/ }));
        expect(dialog.textContent).not.toContain("Direcció d'on ve");
    });

    // Regla del repo: el detall llegeix el mateix «ara» que la targeta (abans, l'hora de l'API de les 18 h contra el
    // valor «current»: dues xifres diferents per a «ara»).
    it('la primera fila del detall és l\'hora d\'ara de les franges', () => {
        renderInTransformedDashboard();
        fireEvent.click(row(/^Temperatura hora a hora/));
        const first = screen.getByRole('dialog').querySelector('[data-hour="0"]')!;
        expect(first.textContent).toContain('ara');
        expect(first.textContent).toContain('10,0°');
        expect(first.textContent).toContain('globals 9,0–11,0°');
    });

    it('les pestanyes del detall canvien de magnitud', () => {
        renderInTransformedDashboard();
        fireEvent.click(row(/^Temperatura hora a hora/));
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByRole('tab', { name: /Ratxes/ }));
        expect(within(dialog).getByRole('heading', { level: 2 }).textContent).toBe('Ratxes');
        expect(dialog.querySelector('[data-hour="3"]')!.textContent).toContain('38 km/h');
    });
});
