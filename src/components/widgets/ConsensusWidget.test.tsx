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
const CALM = build(6);
// Empordà amb tramuntana: més vent sostingut que tots els globals, i les ratxes dins del marge. L'HD el fa venir del N
// (20°) i els dos globals amb vent de debò, del NO (300° i 320°).
const WIND = build(6, {
    hd: i => ({ wind: [6, 18, 24, 21, 6, 6][i], windDir: 20 }),
    ecmwf: () => ({ wind: 8, windDir: 250 }), gfs: () => ({ wind: 12, windDir: 300 }), icon: () => ({ wind: 11, windDir: 320 }),
});

// Les xifres amb la unitat van en blocs que no es parteixen: es busca pel text sencer de l'element més petit que el porta.
const byWholeText = (text: string) => screen.getByText((_, el) =>
    el?.textContent === text && [...(el?.children ?? [])].every(child => child.textContent !== text));

const card = (data = GUSTS, lang = 'ca', unit: WeatherUnit = 'C') => (
    <ConsensusWidget divergence={data.divergence} series={data.series} lang={lang} unit={unit} regionalModelLabel="AROME HD" resolutionKm={1.5} />
);

// Dins del tauler, algun contenidor amb transform crea un context d'apilament propi: un modal fix que hi queda a dins no
// pot pujar per sobre de la capçalera de la pàgina (z-50).
const renderInTransformedDashboard = (data = GUSTS) => render(
    <div data-testid="tauler" style={{ transform: 'translateZ(0)' }}>{card(data)}</div>
);

afterEach(() => { cleanup(); document.body.style.overflow = ''; });

describe('ConsensusWidget — què diu la targeta', () => {
    it('titular i frase amb el fet més clar: ratxes per sobre de tots els globals, quan i quant', () => {
        renderInTransformedDashboard();
        expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Ratxes de fins a 38 km/h, per sobre de tots els globals');
        // La frase compara l'hora on més se n'allunya (les 21 h: 33 contra 8–12, +21), no els extrems de tot el tram.
        expect(screen.getByText('Dijous de 20 a 23 h, AROME HD dona més ratxa que tots els globals. Dijous a les 21 h: 33 km/h contra 8–12 km/h.')).toBeTruthy();
        expect(screen.getByText(/Alta resolució · AROME HD/).textContent).toBe('Alta resolució · AROME HD 1,5 km');
        expect(screen.getByText('fins dv 04 h')).toBeTruthy();
    });

    it('un moment per tocar, amb el tram, els valors, el marge dels globals i quant en surt', () => {
        renderInTransformedDashboard();
        const moment = screen.getByRole('button', { name: /^Dijous de 20 a 23 h: Ratxes de 25–38 km\/h; globals 8–27 km\/h$/ });
        expect(moment.textContent).toContain('dj 20 → 23 h');
        expect(moment.textContent).toContain('+21');
        expect(screen.getByText('Temperatura, vent i pluja: AROME HD no surt del marge dels globals.')).toBeTruthy();
        expect(screen.getByText('tot el període')).toBeTruthy();
    });

    it('un carril per magnitud, que diu quantes hores en surt', () => {
        renderInTransformedDashboard();
        expect(screen.getByRole('button', { name: 'Ratxa hora a hora: 4 hores fora del marge dels globals' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Temperatura hora a hora: totes les hores dins del marge dels globals' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Vent hora a hora: totes les hores dins del marge dels globals' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Pluja hora a hora: totes les hores dins del marge dels globals' })).toBeTruthy();
    });

    it('l\'hora d\'ara: el regional i el marge dels globals, en °C amb coma o en °F enters', () => {
        const { unmount } = render(card());
        expect(screen.getByText('Ara · 19 h')).toBeTruthy();
        expect(byWholeText('AROME HD 10,0° · globals 9,0–11,0°')).toBeTruthy();
        unmount();
        render(card(GUSTS, 'en', 'F'));
        expect(screen.getByText('Now · 19:00')).toBeTruthy();
        expect(byWholeText('AROME HD 50° · global 48–52°')).toBeTruthy();
    });

    // El vent mitjà i les ratxes són coses diferents: cadascun té el seu carril, el seu titular i el seu moment.
    it('el vent mitjà té carril, titular i moment propis, separats de la ratxa', () => {
        render(card(WIND));
        expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Vent de fins a 24 km/h, per sobre de tots els globals');
        expect(screen.getByText('Dijous de 20 a 22 h, AROME HD dona més vent que tots els globals. Dijous a les 21 h: 24 km/h contra 5–12 km/h.')).toBeTruthy();
        expect(screen.getByRole('button', { name: /^Dijous de 20 a 22 h: Vent de 18–24 km\/h; globals 5–12 km\/h; Direcció N · globals NO$/ })).toBeTruthy();
        expect(screen.getByText('Direcció N · globals NO')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Vent hora a hora: 3 hores fora del marge dels globals' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Ratxa hora a hora: totes les hores dins del marge dels globals' })).toBeTruthy();
        expect(screen.getByText('VENT')).toBeTruthy();
        expect(screen.getAllByText('més vent').length).toBeGreaterThan(0); // la llegenda hi és dues vegades (mòbil i escriptori)
    });

    it('quan coincideixen, ho diu i no inventa cap moment', () => {
        render(card(CALM));
        expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('AROME HD i els globals diuen gairebé el mateix');
        expect(screen.getByText('Fins divendres a les 0 h, totes les hores dins del marge dels globals.')).toBeTruthy();
        expect(screen.queryByText(/\+\d/)).toBeNull();
    });

    // Pas de la Casa, 23/11/2026: la fila deia «Neu» amb «0 mm · Global 0 mm». Amb fred, la precipitació és neu en cm.
    it('amb fred, el carril i el moment diuen neu, en cm (els mm d\'aigua × 0,7)', () => {
        const { container } = render(card(COLD));
        expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Fins a 3,0° per sota del global més fred');
        expect(byWholeText('Neu fins a 1,4 cm')).toBeTruthy();
        expect(screen.getByText('NEU')).toBeTruthy();
        expect(container.textContent).not.toMatch(/\d mm/);
    });

    it.each(['ca', 'es', 'en', 'fr'] as const)('en %s, cap clau sense omplir ni abreviatures antigues', lang => {
        for (const data of [GUSTS, COLD, CALM, WIND]) {
            const { container, unmount } = render(card(data, lang));
            expect(container.textContent).not.toMatch(/[{}]|\bGLO\b|\bLOC\b|Δ|best_match/);
            expect(screen.getByRole('heading', { level: 2 }).textContent!.length).toBeGreaterThan(10);
            unmount();
        }
    });
});

describe('ConsensusWidget — detalls fora del tauler', () => {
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

    it('el comparador mostra els quatre gràfics (vent i ratxa per separat) i, amb les fletxes, llegeix una altra hora a tots alhora', () => {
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

    it('un moment obre el detall hora a hora a la seva magnitud', () => {
        renderInTransformedDashboard();
        fireEvent.click(screen.getByRole('button', { name: /^Dijous de 20 a 23 h/ }));
        const dialog = screen.getByRole('dialog', { name: 'Ratxa' });
        expect(screen.getByTestId('tauler').contains(dialog)).toBe(false);
        expect(within(dialog).getByRole('tab', { name: /Ratxa/ }).getAttribute('aria-selected')).toBe('true');
        expect(dialog.querySelector('[data-hour="2"]')!.textContent).toContain('33 km/h+21');
    });

    it("al detall «Vent», cada hora diu d'on ve el vent a l'HD i als globals", () => {
        render(card(WIND));
        fireEvent.click(screen.getByRole('button', { name: /^Vent hora a hora/ }));
        const dialog = screen.getByRole('dialog', { name: 'Vent' });
        expect(dialog.textContent).toContain("Direcció: d'on ve el vent a AROME HD");
        // A les 21 h, amb vent: N contra NO (de color). A les 19 h, amb 6 km/h, no es compara i els globals van d'O a NO.
        const windy = dialog.querySelector('[data-hour="2"]')!;
        expect(windy.textContent).toContain('NNO24 km/h');
        expect(windy.querySelector('.text-teal-300')!.textContent).toBe('N');
        const calm = dialog.querySelector('[data-hour="0"]')!;
        expect(calm.textContent).toContain('O–NO');
        expect(calm.querySelector('.text-teal-300')).toBeNull();
        // Les altres pestanyes no hi porten la direcció.
        fireEvent.click(within(dialog).getByRole('tab', { name: /Ratxa/ }));
        expect(dialog.textContent).not.toContain('Direcció:');
    });

    // Regla del repo: el detall llegeix el mateix «ara» que la targeta (abans, l'hora de l'API de les 18 h contra el
    // valor «current»: dues xifres diferents per a «ara»).
    it('la primera fila del detall és l\'«ara» de la targeta, amb les mateixes xifres', () => {
        renderInTransformedDashboard();
        fireEvent.click(screen.getByRole('button', { name: /^Temperatura hora a hora/ }));
        const first = screen.getByRole('dialog').querySelector('[data-hour="0"]')!;
        expect(first.textContent).toContain('ara');
        expect(first.textContent).toContain('10,0°');
        expect(first.textContent).toContain('globals 9,0–11,0°');
    });

    it('les pestanyes del detall canvien de magnitud', () => {
        renderInTransformedDashboard();
        fireEvent.click(screen.getByRole('button', { name: /^Temperatura hora a hora/ }));
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByRole('tab', { name: /Ratxa/ }));
        expect(within(dialog).getByRole('heading', { level: 2 }).textContent).toBe('Ratxa');
        expect(dialog.querySelector('[data-hour="3"]')!.textContent).toContain('38 km/h');
    });
});
