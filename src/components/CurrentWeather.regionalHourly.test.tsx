// La targeta d'Ara amb el model d'alta resolució. Fins al 04/12/2026 hi havia el botó «Hora a hora · AROME HD · 1,5 km ›»,
// que obria el mateix que el botó del peu de l'evolució horària (HourlyForecastWidget): era repetit i es treu. La previsió
// hora a hora s'obre des d'aquell botó, que ja porta el nom del model; la capçalera no el repeteix.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CurrentWeather from './CurrentWeather';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { REGIONAL_MODELS, type RegionalModel } from '../constants/regionalModels';
import type { Language } from '../translations';

vi.mock('./WeatherIcons', () => ({
    getWeatherIcon: () => <div data-testid="weather-icon" />,
}));

const data = {
    current: {
        temperature_2m: 12, apparent_temperature: 11, weather_code: 0, relative_humidity_2m: 60, wind_speed_10m: 5,
        time: '2026-12-02T23:00', is_day: 0, precipitation: 0, wind_gusts_10m: 10, source: 'AROME HD',
    },
    daily: { time: ['2026-12-02'], temperature_2m_max: [15], temperature_2m_min: [6] },
    hourly: { time: [], temperature_2m: [] },
    location: { name: 'Girona', latitude: 41.98, longitude: 2.82, country: 'ES' },
    utc_offset_seconds: 3600,
} as unknown as ExtendedWeatherData;

const model = (id: RegionalModel['id']) => REGIONAL_MODELS.find(m => m.id === id)!;

const renderCard = (lang: Language, activeRegionalModel: RegionalModel | null, weatherData = data) => render(
    <CurrentWeather
        data={weatherData} effectiveCode={0} unit="C" lang={lang} isFavorite={false} onToggleFavorite={() => {}}
        onShowRadar={() => {}} aqiData={null}
        activeRegionalModel={activeRegionalModel} compact hideRadarButton
    />
);

describe('CurrentWeather → amb el model d\'alta resolució', () => {
    it('la targeta ja no porta el botó «Hora a hora» (és al peu de l\'evolució horària)', () => {
        for (const lang of ['ca', 'es', 'en', 'fr'] as Language[]) {
            const { unmount } = renderCard(lang, model('AROME_HD'));
            expect(screen.queryByRole('button', { name: /Hora a hora|Hour by hour|Heure par heure/ })).toBeNull();
            expect(screen.queryByText(/1[,.]5 km/)).toBeNull();
            unmount();
        }
    });

    it('la capçalera no hi posa el distintiu del model: el nom és al botó del peu de l\'evolució horària', () => {
        renderCard('ca', model('AROME_HD'));
        expect(screen.queryByText('AROME HD')).toBeNull();
        expect(screen.queryByText('Model global')).toBeNull();
    });

    it('l\'estrella fa com a mínim 44 px, té el focus visible i és al grup del lloc, a dalt de la targeta', () => {
        renderCard('ca', model('AROME_HD'));
        const star = screen.getByRole('button', { name: 'Afegir als favorits' });
        expect(star.className).toContain('h-11');
        expect(star.className).toContain('focus-visible:ring-2');
        expect(screen.getByRole('group', { name: 'Aquest lloc' })).toContainElement(star);
    });

    it('sense model actiu (la previsió surt dels globals), la capçalera diu "Model global"', () => {
        const globalData = { ...data, current: { ...data.current, source: 'ECMWF' } } as ExtendedWeatherData;
        renderCard('ca', null, globalData);
        expect(screen.getByText('Model global')).toBeTruthy();
    });
});
