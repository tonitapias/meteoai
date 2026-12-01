// src/components/widgets/SnowLevelWidget.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SnowLevelWidget } from './SnowLevelWidget';
import { buildSnowLevelWindow } from '../../utils/snowLevelWindow';

// 48 hores a partir de les 20:00: la cota baixa de 1.800 m a 900 m a les 14 h i torna a pujar.
const hours = (levels: (number | null)[]) => levels.map((snowLevel, i) => {
    const d = new Date(Date.UTC(2026, 9, 16, 20 + i));
    return { time: d.toISOString().slice(0, 16), snowLevel };
});
const DIP = Array.from({ length: 48 }, (_, i) => 900 + Math.abs(i - 14) * 60);

describe('buildSnowLevelWindow', () => {
    it('agafa les 48 primeres hores, la primera hora amb la cota mínima i la màxima', () => {
        const w = buildSnowLevelWindow(hours([...DIP, 100, 100]));
        expect(w.entries).toHaveLength(48);
        expect(w.min).toEqual({ idx: 14, value: 900 });
        expect(w.max).toBe(900 + 33 * 60);
    });

    it('les hores sense dada queden com a null i no compten per a la mínima', () => {
        const w = buildSnowLevelWindow(hours([null, 1200, Number.NaN, 1100]));
        expect(w.entries.map(e => e.snowLevel)).toEqual([null, 1200, null, 1100]);
        expect(w.min).toEqual({ idx: 3, value: 1100 });
    });

    it('sense sèrie no hi ha ni mínima ni màxima', () => {
        expect(buildSnowLevelWindow(undefined)).toEqual({ entries: [], min: null, max: null });
    });
});

describe('SnowLevelWidget', () => {
    it('amb la isoterma sota el terreny diu "en superfície" i "a qualsevol cota", no xifres negatives ni inventades', () => {
        // Kíev (169 m), 30-11-2026: ICON dona -120 m. Abans el giny deia "0 °C · 300 m".
        render(<SnowLevelWidget freezingLevel={-120} chartData={hours([0, 0, 0])} elevation={169} unit="C" lang="ca" />);
        expect(screen.getByText('0 °C · En superfície')).toBeTruthy();
        // Cota de 0 m: neva a qualsevol altitud, i es diu així (també a la mínima de 48 h).
        expect(screen.getByText('A qualsevol cota')).toBeTruthy();
        expect(screen.getByText('A qualsevol cota · ara mateix')).toBeTruthy();
        expect(screen.queryByText('0')).toBeNull();
    });

    it('amb inversió no dona cap cota: ho diu i ensenya la isoterma real', () => {
        render(<SnowLevelWidget freezingLevel={1610} snowInversion chartData={hours([null, null, null])} elevation={83} unit="C" lang="ca" />);
        expect(screen.getByText('Inversió')).toBeTruthy();
        expect(screen.getByText('A terra fa 0 °C o menys i més amunt fa més calor: la cota de neu no es pot calcular')).toBeTruthy();
        // El perill que diuen les observacions (62 % de pluja gelant a les hores d'inversió), sense cap consell.
        expect(screen.getByText('Si hi precipita, sovint és pluja que es glaça en tocar terra')).toBeTruthy();
        expect(screen.getByText('0 °C · 1610 m')).toBeTruthy();
        expect(screen.queryByText('1310')).toBeNull();
    });

    it('ensenya la cota d\'ara (isoterma − 300 m), la isoterma i la mínima de 48 h amb quan arriba', () => {
        render(<SnowLevelWidget freezingLevel={2040} chartData={hours(DIP)} elevation={1608} unit="C" lang="ca" />);
        expect(screen.getByText('1740')).toBeTruthy();
        expect(screen.getByText('0 °C · 2040 m')).toBeTruthy();
        expect(screen.getByText("900 m · d'aquí a 14 h")).toBeTruthy();
        expect(screen.getByText('Aquí · 1608 m')).toBeTruthy();
    });

    it('si la mínima és ara mateix ho diu així, i en peus quan la unitat és °F', () => {
        render(<SnowLevelWidget freezingLevel={1200} chartData={hours([900, 1000, 1100])} unit="F" lang="en" />);
        expect(screen.getByText('2953')).toBeTruthy();
        expect(screen.getByText('FEET')).toBeTruthy();
        expect(screen.getByText('2953 ft · right now')).toBeTruthy();
    });

    it('sense sèrie horària encara mostra la cota d\'ara, sense mínima ni eix de temps', () => {
        render(<SnowLevelWidget freezingLevel={1500} unit="C" lang="es" />);
        expect(screen.getByText('1200')).toBeTruthy();
        expect(screen.queryByText('Mínima 48 h')).toBeNull();
        expect(screen.queryByText('+48 h')).toBeNull();
    });

    it('sense isoterma vàlida diu que no hi ha dades', () => {
        render(<SnowLevelWidget freezingLevel={Number.NaN} unit="C" lang="fr" />);
        expect(screen.getByText('--')).toBeTruthy();
        expect(screen.getByText('PAS DE DONNÉES')).toBeTruthy();
    });
});
