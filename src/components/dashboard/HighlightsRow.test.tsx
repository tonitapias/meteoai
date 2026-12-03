import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HighlightsRow } from './HighlightsRow';
import { PanelPlaceLine } from './PanelPlaceLine';
import { TRANSLATIONS } from '../../translations';
import type { DetailTeaserItem } from '../../utils/detailTeaser';

const items: DetailTeaserItem[] = [
    { key: 'planet', text: 'Cicló de categoria 5', value: 'Cicló de categoria 5', compactText: 'cicló', entry: { kind: 'cyclone', id: 'E1' }, icon: 'cyclone' },
    { key: 'pressure', text: 'Pressió 1007 hPa', value: '1007 hPa' },
    { key: 'air', text: "Qualitat de l'aire bona", value: 'Bona' },
    { key: 'moon', text: 'Creixent', value: 'Creixent' },
    { key: 'visibility', text: 'Visibilitat 40 km', value: '40 km' },
];

describe('HighlightsRow → els destacats d\'Ara', () => {
    it('cada lectura porta a la pestanya del seu giny; la del planeta n\'obre la fitxa', () => {
        const onGoTo = vi.fn();
        const onOpenPlanet = vi.fn();
        render(<HighlightsRow items={items} strings={TRANSLATIONS.ca.tabs} onGoTo={onGoTo} onOpenPlanet={onOpenPlanet} />);
        expect(screen.getByRole('navigation', { name: 'Destacats' })).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Pressió 1007 hPa · Detall' }));
        fireEvent.click(screen.getByRole('button', { name: 'Aire Bona · Detall' }));
        fireEvent.click(screen.getByRole('button', { name: 'Visibilitat 40 km · Detall' }));
        fireEvent.click(screen.getByRole('button', { name: 'Lluna Creixent · Cel' }));
        expect(onGoTo.mock.calls.map(([tab]) => tab)).toEqual(['detail', 'detail', 'detail', 'sky']);

        fireEvent.click(screen.getByRole('button', { name: 'Planeta: Cicló de categoria 5' }));
        expect(onOpenPlanet).toHaveBeenCalledWith({ kind: 'cyclone', id: 'E1' });
        expect(onGoTo).toHaveBeenCalledTimes(4);
    });

    // Auditoria d'Ara del 03/12/2026: eren xips de mida diferent en files desiguals; ara, una llista de lectures.
    it('una llista: l\'etiqueta de cada lectura en l\'idioma i el valor sol', () => {
        render(<HighlightsRow items={items.slice(1)} strings={TRANSLATIONS.fr.tabs} onGoTo={() => {}} onOpenPlanet={() => {}} />);
        const rows = screen.getAllByRole('listitem');
        expect(rows.map((li) => li.textContent)).toEqual(['Pression1007 hPa', 'AirBona', 'LuneCreixent', 'Visibilité40 km']);
    });

    // A 320 px, el valor tenia una columna de 96 px i el titular del planeta hi feia 5 línies. Ara, si no hi cap sencer,
    // baixa sota l'etiqueta (la disposició la fa el navegador; aquí es comprova que l'estructura ho permet).
    it("l'etiqueta i el valor poden fer dues línies: el valor no queda tancat en una columna estreta", () => {
        render(<HighlightsRow items={items.slice(0, 1)} strings={TRANSLATIONS.ca.tabs} onGoTo={() => {}} onOpenPlanet={() => {}} />);
        const value = screen.getByText('Cicló de categoria 5');
        const pair = value.parentElement!;
        expect(pair.className).toContain('flex-wrap');
        expect(value.className).toContain('grow');
        expect(value.className).not.toContain('min-w-0');
        expect(screen.getByText('Planeta').className).toContain('w-[5.25rem]');
    });

    it('sense valor, la lectura fa servir el text sencer', () => {
        render(<HighlightsRow items={[{ key: 'pressure', text: 'Pressió 1007 hPa' }]} strings={TRANSLATIONS.ca.tabs} onGoTo={() => {}} onOpenPlanet={() => {}} />);
        expect(screen.getByRole('listitem').textContent).toBe('PressióPressió 1007 hPa');
    });

    it('sense valors, no pinta res', () => {
        const { container } = render(<HighlightsRow items={[]} strings={TRANSLATIONS.ca.tabs} onGoTo={() => {}} onOpenPlanet={() => {}} />);
        expect(container.firstChild).toBeNull();
    });
});

describe('PanelPlaceLine → el lloc a dalt de les altres pestanyes', () => {
    it('el nom i l\'hora del lloc', () => {
        render(<PanelPlaceLine name="Barcelona" localTime={new Date(2026, 10, 13, 9, 5)} />);
        expect(screen.getByText('Barcelona')).toBeTruthy();
        expect(screen.getByText('09:05')).toBeTruthy();
    });

    it('sense nom, res; sense hora, només el nom', () => {
        const { container, rerender } = render(<PanelPlaceLine name="  " localTime={new Date()} />);
        expect(container.firstChild).toBeNull();
        rerender(<PanelPlaceLine name="Girona" localTime={null} />);
        expect(screen.getByText('Girona')).toBeTruthy();
        expect(screen.queryByText(/\d\d:\d\d/)).toBeNull();
    });
});
