// src/components/SmartChartReadout.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SmartChartReadout } from './SmartChartReadout';

const base = { title: '02:00 · dt. 1', isNow: true, nowLabel: 'ARA', source: 'MODEL GLOBAL', models: [], hint: '', minHeight: 92 };

describe('SmartChartReadout', () => {
    it('una xifra amb unitat va partida: la xifra en gran i la unitat a part', () => {
        render(<SmartChartReadout {...base} value="1120 m" />);
        expect(screen.getByText('1120')).toBeTruthy();
        expect(screen.getByText('m')).toBeTruthy();
    });

    it('un text sense xifra ("Qualsevol cota") no es parteix com si "cota" fos la unitat', () => {
        // Kíev, 1-12-2026: la cota de neu de 0 m es diu "a qualsevol cota" (snowLevelText.ts).
        render(<SmartChartReadout {...base} value="Qualsevol cota" />);
        expect(screen.getByText('Qualsevol cota')).toBeTruthy();
        expect(screen.queryByText('Qualsevol')).toBeNull();
    });
});
