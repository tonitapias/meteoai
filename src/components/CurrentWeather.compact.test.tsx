// La targeta principal compacta (interfície per pestanyes): al mòbil, la icona al costat de la temperatura.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import CurrentWeather from './CurrentWeather';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { REGIONAL_MODELS } from '../constants/regionalModels';

vi.mock('./WeatherIcons', () => ({
    getWeatherIcon: (_code: unknown, className: string) => <div data-testid="weather-icon" data-size={className} />,
}));

const data = {
    current: {
        temperature_2m: 20, apparent_temperature: 21, weather_code: 1, relative_humidity_2m: 50, wind_speed_10m: 10,
        time: '2026-11-13T12:00', is_day: 1, precipitation: 0, wind_gusts_10m: 15,
    },
    daily: { time: ['2026-11-13'], temperature_2m_max: [22], temperature_2m_min: [14] },
    hourly: { time: [], temperature_2m: [] },
    location: { name: 'Barcelona', latitude: 41.38, longitude: 2.17, country: 'ES' },
    utc_offset_seconds: 3600,
} as unknown as ExtendedWeatherData;

const renderCard = (compact?: boolean) => render(
    <CurrentWeather
        data={data} effectiveCode={1} unit="C" lang="ca" isFavorite={false} onToggleFavorite={() => {}}
        onShowRadar={() => {}} aqiData={null} compact={compact}
    />
);

// La icona i la temperatura comparteixen fila si la fila de la temperatura conté la icona.
const iconBesideTemperature = () => {
    const temperatureRow = screen.getByTestId('current-temp').closest('.flex-wrap');
    return !!temperatureRow && temperatureRow.contains(screen.getByTestId('weather-icon'));
};

describe('CurrentWeather → targeta compacta', () => {
    const originalMatchMedia = window.matchMedia;
    afterEach(() => { window.matchMedia = originalMatchMedia; });

    it('sense `compact`, la de sempre: la icona gran a sota, no al costat de la temperatura', () => {
        renderCard();
        expect(screen.getAllByTestId('weather-icon')).toHaveLength(1);
        expect(iconBesideTemperature()).toBe(false);
        expect(screen.getByTestId('weather-icon').getAttribute('data-size')).toContain('w-40');
        // El vent a tota l'amplada, amb el nom llarg.
        expect(screen.getByText('Vent')).toBeTruthy();
    });

    it('compacta al mòbil: una sola icona, més petita, a la fila de la temperatura', () => {
        renderCard(true);
        expect(screen.getAllByTestId('weather-icon')).toHaveLength(1);
        expect(iconBesideTemperature()).toBe(true);
        expect(screen.getByTestId('weather-icon').getAttribute('data-size')).toContain('w-24');
        // El vent, la humitat i la sensació, en una sola fila (els noms curts); els botons, igual.
        // El nom llarg («Dinàmica de Vent») ara també és «Vent» (auditoria d'UX del 16/11/2026, B15).
        expect(screen.getByText('Vent')).toBeTruthy();
        expect(screen.getByText('Humitat')).toBeTruthy();
        expect(screen.getByText('Sensació')).toBeTruthy();
        expect(screen.getByRole('button', { name: /radar/i })).toBeTruthy();
    });

    // 04/12/2026: el botó «Hora a hora · AROME HD» de la targeta era repetit (és al peu de l'evolució horària) i es treu.
    it('amb `hideRadarButton` (el Radar és a la barra de pestanyes), sense RADAR ni «Hora a hora»; l\'estrella hi és', () => {
        const props = {
            data, effectiveCode: 1, unit: 'C' as const, lang: 'ca' as const, isFavorite: false, onToggleFavorite: () => {},
            onShowRadar: () => {}, aqiData: null,
            activeRegionalModel: REGIONAL_MODELS.find(m => m.id === 'AROME_HD')!,
        };
        const { rerender } = render(<CurrentWeather {...props} />);
        expect(screen.getByRole('button', { name: /radar/i })).toBeTruthy();
        rerender(<CurrentWeather {...props} hideRadarButton />);
        expect(screen.queryByRole('button', { name: /radar/i })).toBeNull();
        expect(screen.queryByRole('button', { name: /Hora a hora/ })).toBeNull();
        expect(screen.getByRole('button', { name: 'Afegir als favorits' })).toBeTruthy();
    });

    // Auditoria d'Ara del 03/12/2026: l'estrella ja no va a la fila d'accions (feia parella amb «Hora a hora»).
    it("sense Radar ni model HD, l'estrella és a la cantonada de la targeta i no hi ha fila d'accions", () => {
        render(
            <CurrentWeather
                data={data} effectiveCode={1} unit="C" lang="ca" isFavorite={false} onToggleFavorite={() => {}}
                onShowRadar={() => {}} aqiData={null} hideRadarButton
            />
        );
        const star = screen.getByRole('button', { name: 'Afegir als favorits' });
        const place = screen.getByRole('group', { name: 'Aquest lloc' });
        expect(place).toContainElement(star);
        expect(place.className).toContain('absolute');
        // Sense onShare, l'estrella sola dins del grup.
        expect(place.querySelectorAll('button')).toHaveLength(1);
        expect(screen.queryByRole('button', { name: /Hora a hora|Radar/ })).toBeNull();
    });

    it('compacta però a partir de 768 px: la targeta de sempre', () => {
        window.matchMedia = vi.fn().mockReturnValue({
            matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
        }) as unknown as typeof window.matchMedia;
        renderCard(true);
        expect(iconBesideTemperature()).toBe(false);
        expect(screen.getByTestId('weather-icon').getAttribute('data-size')).toContain('w-40');
    });
});
