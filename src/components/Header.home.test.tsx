// src/components/Header.home.test.tsx
// Botó Inici del tauler: torna a la benvinguda (vegeu goHome a useAppController). I l'engranatge de «Configuració».
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Header from './Header';
import { TRANSLATIONS, type Language } from '../translations';

const fetchWeatherByCoords = vi.fn();
const goHome = vi.fn();
const setShowSettings = vi.fn();
const toggleDebug = vi.fn();
let lang: Language = 'ca';

vi.mock('../context/AppContext', () => ({
    useAppContext: () => ({
        actions: { fetchWeatherByCoords, goHome, setShowSettings, setViewMode: vi.fn(), toggleDebug },
        state: { loading: false, favorites: [] },
        flags: { lang },
        t: TRANSLATIONS[lang]
    })
}));

let resolveCoords: (coords: { lat: number; lon: number }) => void = () => {};
vi.mock('../context/GeoLocationContext', () => ({
    useGeoLocation: () => ({
        getCoordinates: () => new Promise<{ lat: number; lon: number }>((resolve) => { resolveCoords = resolve; })
    })
}));
vi.mock('../services/geocodingService', () => ({
    reverseGeocode: () => Promise.resolve({ city: 'Girona', country: 'Espanya' })
}));
vi.mock('../hooks/useCitySearch', () => ({
    useCitySearch: () => ({ query: '', setQuery: vi.fn(), suggestions: [], isSearching: false, selectedIndex: -1, setSelectedIndex: vi.fn() })
}));
vi.mock('../hooks/usePreferences', () => ({ usePreferences: () => ({ favorites: [] }) }));
vi.mock('./ViewModeChip', () => ({ default: () => null }));

describe('Header: botó Inici', () => {
    beforeEach(() => {
        lang = 'ca';
        fetchWeatherByCoords.mockClear();
        goHome.mockClear();
        setShowSettings.mockClear();
    });

    it.each([
        ['ca', "Torna a l'inici", 'Inici'],
        ['es', 'Volver al inicio', 'Inicio'],
        ['en', 'Back to home', 'Home'],
        ['fr', "Retour à l'accueil", 'Accueil']
    ] as const)('%s: el nom accessible conté el text visible i el botó torna a l\'inici', (code, aria, visible) => {
        lang = code;
        render(<Header />);
        const button = screen.getByRole('button', { name: aria });

        expect(button).toHaveTextContent(visible);
        expect(aria.toLowerCase()).toContain(visible.toLowerCase());
        expect(button).toHaveAttribute('type', 'button');

        fireEvent.click(button);
        expect(goHome).toHaveBeenCalledTimes(1);
    });

    // Auditoria d'Ara del 03/12/2026: al mòbil, el logotip i el cercador feien dues files. Ara el logotip és el botó Inici
    // (una sola tecla, que a 768 px o més mostra la casa i el text) i tot hi cap en una fila.
    it('al mòbil, el botó Inici és el logotip; a 768 px o més, la casa i el text', () => {
        render(<Header />);
        const button = screen.getByRole('button', { name: "Torna a l'inici" });
        const logo = button.querySelector('img')!;
        expect(logo.className).toContain('md:hidden');
        expect(logo.getAttribute('alt')).toBe('');
        expect(button.querySelector('svg.lucide-house')!.getAttribute('class')).toContain('hidden md:block');
        expect(screen.getAllByRole('button', { name: "Torna a l'inici" })).toHaveLength(1);
    });

    it('la marca METEOTONI AI no és cap botó i cinc tocs no hi fan res (el mode de depuració és al peu)', () => {
        toggleDebug.mockClear();
        render(<Header />);
        const brand = screen.getByText('METEOTONI AI');
        expect(brand.closest('button')).toBeNull();
        for (let i = 0; i < 5; i++) fireEvent.click(brand);
        expect(toggleDebug).not.toHaveBeenCalled();
    });

    it("té una àrea tàctil d'almenys 44 px", () => {
        render(<Header />);
        const button = screen.getByRole('button', { name: "Torna a l'inici" });
        expect(button.className).toContain('min-w-[44px]');
        expect(button.className).toContain('min-h-[44px]');
    });

    it("si el GPS respon després d'haver tornat a l'inici, no torna a obrir el tauler", async () => {
        const { unmount } = render(<Header />);
        fireEvent.click(screen.getByRole('button', { name: 'Utilitzar la meva ubicació actual' }));

        // Inici: el tauler (i la capçalera) desapareixen mentre el GPS encara busca.
        unmount();
        await act(async () => { resolveCoords({ lat: 41.98, lon: 2.82 }); });

        expect(fetchWeatherByCoords).not.toHaveBeenCalled();
    });
});

describe("Header: engranatge de Configuració", () => {
    beforeEach(() => {
        lang = 'ca';
        setShowSettings.mockClear();
    });

    it.each([
        ['ca', 'Configuració'],
        ['es', 'Configuración'],
        ['en', 'Settings'],
        ['fr', 'Réglages']
    ] as const)("%s: té nom, mida tàctil de 44 px i obre el full", (code, name) => {
        lang = code;
        render(<Header />);
        const button = screen.getByRole('button', { name });

        expect(button).toHaveAttribute('type', 'button');
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        expect(button.className).toContain('min-w-[44px]');
        expect(button.className).toContain('min-h-[44px]');

        fireEvent.click(button);
        expect(setShowSettings).toHaveBeenCalledWith(true);
    });
});
