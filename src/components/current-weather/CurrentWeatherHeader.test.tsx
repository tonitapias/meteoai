// src/components/current-weather/CurrentWeatherHeader.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CurrentWeatherHeader, type SharedPositionInfo } from './CurrentWeatherHeader';
import { locationTitleSize } from '../../utils/locationTitleSize';
import { TRANSLATIONS, type Language } from '../../translations';
import { formatCoordsText, googleMapsDirectionsLink, googleMapsLink } from '../../utils/placeLink';

const sharedPosition = (lang: Language): SharedPositionInfo => ({
    label: TRANSLATIONS[lang].share.sharedPosition,
    coords: formatCoordsText(41.9831458, 2.8249319),
    mapsUrl: googleMapsLink(41.9831458, 2.8249319),
    directionsUrl: googleMapsDirectionsLink(41.9831458, 2.8249319),
    openLabel: TRANSLATIONS[lang].share.openInMaps,
    directionsLabel: TRANSLATIONS[lang].share.directions
});

describe('CurrentWeatherHeader: posició compartida', () => {
    it('diu "Posició compartida" en lloc del país, amb les coordenades i els dos enllaços de Google Maps', () => {
        render(<CurrentWeatherHeader locationName="Girona" country="Espanya" modelLabel={null} sharedPosition={sharedPosition('ca')} />);

        expect(screen.getByText('Posició compartida')).toBeInTheDocument();
        expect(screen.queryByText('Espanya')).toBeNull();
        expect(screen.getByText('41.98315, 2.82493')).toBeInTheDocument();

        const open = screen.getByRole('link', { name: 'Obre a Google Maps' });
        expect(open).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=41.98315,2.82493');
        const directions = screen.getByRole('link', { name: 'Com arribar-hi' });
        expect(directions).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=41.98315,2.82493');
        // Pestanya nova, sense donar accés a l'app ni dir-li d'on ve.
        for (const link of [open, directions]) {
            expect(link).toHaveAttribute('target', '_blank');
            expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        }
    });

    it('els botons van traduïts als 4 idiomes', () => {
        const expected: Record<Language, [string, string, string]> = {
            ca: ['Posició compartida', 'Obre a Google Maps', 'Com arribar-hi'],
            es: ['Posición compartida', 'Abrir en Google Maps', 'Cómo llegar'],
            fr: ['Position partagée', 'Ouvrir dans Google Maps', 'Itinéraire'],
            en: ['Shared location', 'Open in Google Maps', 'Directions'],
        };
        for (const [lang, [label, open, directions]] of Object.entries(expected) as [Language, [string, string, string]][]) {
            const { unmount } = render(<CurrentWeatherHeader locationName="Girona" modelLabel={null} sharedPosition={sharedPosition(lang)} />);
            expect(screen.getByText(label)).toBeInTheDocument();
            expect(screen.getByRole('link', { name: open })).toBeInTheDocument();
            expect(screen.getByRole('link', { name: directions })).toBeInTheDocument();
            unmount();
        }
    });

    it('un lloc qualsevol: el país i cap enllaç de mapa', () => {
        render(<CurrentWeatherHeader locationName="Girona" country="Espanya" modelLabel={null} />);
        expect(screen.getByText('Espanya')).toBeInTheDocument();
        expect(screen.queryByRole('link')).toBeNull();
    });
});

// Auditoria d'Ara del 03/12/2026: l'altitud era el tercer element de la fila de l'hora i, a 320 px, baixava sola a una
// segona línia amb un separador penjat. Ara va dins de la insígnia del lloc. El botó Compartir ha passat a PlaceActions.
describe('CurrentWeatherHeader: altitud a la insígnia del lloc', () => {
    it("la insígnia del país diu l'altitud, amb el nom per al lector de pantalla", () => {
        render(<CurrentWeatherHeader locationName="Girona" country="Espanya" modelLabel={null} elevation={76.4} altitudeLabel="Altitud" time="10:00" date="03/12/2026" />);
        const badge = screen.getByText('Espanya').parentElement!;
        expect(badge).toContainElement(screen.getByText('76 m'));
        expect(badge.textContent).toContain('Altitud 76 m');
        // La fila de l'hora només porta l'hora i la data.
        const timeRow = screen.getByText('10:00').parentElement!;
        expect(timeRow.textContent).not.toContain(' m');
    });

    // "Posició compartida" ja omple el distintiu: a 320 px, l'altitud s'hi partia ("78 / M").
    it('amb una posició rebuda, va al costat de les coordenades', () => {
        render(<CurrentWeatherHeader locationName="Viena" modelLabel="GeoSphere AT" elevation={190} sharedPosition={sharedPosition('ca')} />);
        expect(screen.getByText('Posició compartida').parentElement!.textContent).toBe('Posició compartida');
        const coordsRow = screen.getByText('41.98315, 2.82493').parentElement!;
        expect(coordsRow).toContainElement(screen.getByText('190 m'));
        expect(coordsRow.textContent).toContain('Altitud 190 m');
    });

    it("sense altitud vàlida, cap xifra ni separador", () => {
        render(<CurrentWeatherHeader locationName="Girona" country="Espanya" modelLabel={null} elevation={null} />);
        expect(screen.getByText('Espanya').parentElement!.textContent).toBe('Espanya');
    });

    it("no hi ha cap botó a la capçalera (l'estrella i Compartir són a PlaceActions)", () => {
        render(<CurrentWeatherHeader locationName="Girona" modelLabel={null} reserveActionsSpace />);
        expect(screen.queryByRole('button')).toBeNull();
    });
});

describe('locationTitleSize: el nom no es parteix a mitja paraula', () => {
    it('noms curts, la mida gran de sempre (també a la tauleta)', () => {
        expect(locationTitleSize('Girona')).toBe('text-4xl md:text-6xl');
        expect(locationTitleSize('Reus')).toBe('text-4xl md:text-6xl');
    });

    // "BARCELO / NA" a la tauleta: 9 lletres a 60 px no hi cabien.
    it('com més llarga la paraula més llarga, més petita la lletra', () => {
        expect(locationTitleSize('Sabadell')).toBe('text-4xl md:text-5xl lg:text-6xl');
        expect(locationTitleSize('Barcelona')).toBe('text-4xl lg:text-6xl xl:text-[3.5rem]');
        expect(locationTitleSize('Vilafranca del Penedès')).toBe('text-[2rem] sm:text-4xl lg:text-6xl xl:text-5xl');
        expect(locationTitleSize('Castelldefels')).toBe('text-[1.75rem] sm:text-[2rem] lg:text-5xl xl:text-4xl');
        expect(locationTitleSize('Llanfairpwllgwyngyll')).toBe('text-2xl sm:text-[1.75rem] lg:text-4xl xl:text-[2rem]');
    });

    it('compta per paraules (els guionets també separen)', () => {
        expect(locationTitleSize('Sant Feliu de Guíxols')).toBe('text-4xl md:text-5xl lg:text-6xl');
        expect(locationTitleSize('Castelló-de-la-Plana')).toBe('text-4xl md:text-5xl lg:text-6xl');
    });
});

// Auditoria d'UX del 16/11/2026 (M4): a Buenos Aires, "MODEL GLOBAL" sense cap explicació (només al tooltip del peu).
describe('CurrentWeatherHeader: model global', () => {
    it('sense model regional, el distintiu en l\'idioma i una frase que diu per què', () => {
        const tr = TRANSLATIONS.es;
        render(<CurrentWeatherHeader locationName="Buenos Aires" modelLabel={null} globalModelLabel={tr.globalModelBadge} globalModelHint={tr.globalModelHint} />);
        expect(screen.getByText(tr.globalModelBadge)).toBeInTheDocument();
        expect(screen.getByText(tr.globalModelHint)).toBeInTheDocument();
    });

    it('amb model regional, cap frase del global', () => {
        const tr = TRANSLATIONS.ca;
        render(<CurrentWeatherHeader locationName="Girona" modelLabel="AROME HD" globalModelLabel={tr.globalModelBadge} globalModelHint={tr.globalModelHint} />);
        expect(screen.queryByText(tr.globalModelHint)).toBeNull();
    });
});

// Auditoria d'UX del 16/11/2026 (B12): el títol h1 era la temperatura ("19°") i la ciutat un h2.
describe('CurrentWeatherHeader: títol principal', () => {
    it('la ciutat és el h1', () => {
        render(<CurrentWeatherHeader locationName="Barcelona" modelLabel="AROME HD" />);
        expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Barcelona');
    });
});

// Auditoria d'UX del 16/11/2026 (B7): "AROME HD" sortia a la capçalera, al botó del model i a la franja de 24 h.
describe('CurrentWeatherHeader: un sol distintiu del model', () => {
    it('si la targeta ja té el botó del model regional, la capçalera no el repeteix', () => {
        render(<CurrentWeatherHeader locationName="Barcelona" modelLabel="AROME HD" regionalBadgeElsewhere />);
        expect(screen.queryByText('AROME HD')).toBeNull();
    });

    it('sense el botó, el distintiu hi és', () => {
        render(<CurrentWeatherHeader locationName="Barcelona" modelLabel="AROME HD" />);
        expect(screen.getByText('AROME HD')).toBeInTheDocument();
    });
});
