// src/components/widgets/HourlyForecastWidget.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HourlyForecastWidget } from './HourlyForecastWidget';

// Auditoria d'UX del 16/11/2026 (B6): "19H 96 %" i "20H 4 mm" a la mateixa franja, sense llegenda.
const hour = (time: string, precipText: string) => ({ time, temp: 18, icon: null, precip: 0, precipText, isNow: false });

describe('HourlyForecastWidget — llegenda de la pluja', () => {
    it('amb xifres de pluja, la llegenda diu què és cada unitat', () => {
        render(<HourlyForecastWidget lang="ca" data={[hour('19H', '96%'), hour('20H', '4 mm')] as never} />);
        expect(screen.getByText('% probabilitat · mm quantitat')).toBeInTheDocument();
    });

    it('amb neu, la llegenda diu cm (la tira mostra la neu en cm)', () => {
        render(<HourlyForecastWidget lang="ca" data={[hour('03H', '0,1 cm'), hour('04H', '40%')] as never} />);
        expect(screen.getByText('% probabilitat · cm neu')).toBeInTheDocument();
    });

    it('amb pluja i neu a la mateixa tira, diu totes dues unitats', () => {
        render(<HourlyForecastWidget lang="en" data={[hour('03H', '0.4 mm'), hour('09H', '1 cm')] as never} />);
        expect(screen.getByText('% chance · mm rain · cm snow')).toBeInTheDocument();
    });

    // Auditoria d'Ara del 03/12/2026: al costat del títol, a 375 px, tots dos feien dues línies.
    it('la llegenda va al peu, amb «Hora a hora · AROME HD ›»; el títol, sol a la capçalera', () => {
        render(<HourlyForecastWidget lang="ca" data={[hour('19H', '96 %')] as never} onOpenHighRes={() => {}} highResModel="AROME HD" />);
        const legend = screen.getByText('% probabilitat · mm quantitat');
        expect(legend.parentElement).toContainElement(screen.getByRole('button', { name: 'Hora a hora · AROME HD' }));
        expect(screen.getByText('Evolució Horària').className).toContain('whitespace-nowrap');
    });

    // 03/12/2026: «Heure par heure · GeoSphere AT ›» a 320 px deixava la llegenda en 9 px, una lletra per línia. Des del
    // 04/12/2026 el botó va en una fila seva, sota la llegenda, i la llegenda té tota l'amplada.
    it('amb un nom llarg, la llegenda no s\'estreny: el botó va a sota, en una fila seva', () => {
        render(<HourlyForecastWidget lang="fr" data={[hour('19H', '96 %')] as never} onOpenHighRes={() => {}} highResModel="GeoSphere AT" />);
        const legend = screen.getByText('% probabilité · mm quantité');
        const button = screen.getByRole('button', { name: 'Heure par heure · GeoSphere AT' });
        expect(legend.parentElement?.className).toContain('flex-col');
        expect(legend.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('sense cap xifra de pluja, no hi ha llegenda', () => {
        render(<HourlyForecastWidget lang="es" data={[hour('19H', ''), hour('20H', '')] as never} />);
        expect(screen.queryByText('% probabilidad · mm cantidad')).toBeNull();
    });
});

// L'accés d'Ara a la previsió hora a hora del model d'alta resolució (des del 04/12/2026, l'únic: el botó de la targeta
// era repetit). Abans deia «Alta resolució ›», que no s'entenia (03/12/2026): ara diu què obre i amb quin model.
describe('HourlyForecastWidget — peu «Hora a hora · AROME HD ›»', () => {
    it('amb el model d\'alta resolució, el peu porta l\'enllaç, que obre un diàleg', () => {
        const open = vi.fn();
        render(<HourlyForecastWidget lang="ca" data={[hour('19H', '')] as never} onOpenHighRes={open} highResModel="AROME HD" />);
        const link = screen.getByRole('button', { name: 'Hora a hora · AROME HD' });
        expect(link.getAttribute('aria-haspopup')).toBe('dialog');
        expect(link.querySelector('svg.lucide-chevron-right')).not.toBeNull();
        fireEvent.click(link);
        expect(open).toHaveBeenCalledTimes(1);
    });

    // 04/12/2026: el mateix botó que «Compara els models» (Previsió) i «Tot el detall» (Cel), amb una línia que diu què
    // hi ha a dins.
    it('és el botó dels detalls grans, amb la línia de sota en l\'idioma de l\'app', () => {
        render(<HourlyForecastWidget lang="es" data={[hour('19H', '')] as never} onOpenHighRes={() => {}} highResModel="AROME HD" />);
        const button = screen.getByRole('button', { name: 'Hora a hora · AROME HD' });
        expect(button.className).toContain('bg-indigo-500/[0.12]');
        expect(button.className).toContain('min-h-[58px]');
        expect(button).toHaveAccessibleDescription('Cielo, temperatura, lluvia y viento de cada hora');
    });

    it('en l\'idioma de l\'app', () => {
        render(<HourlyForecastWidget lang="fr" data={[hour('19H', '')] as never} onOpenHighRes={() => {}} highResModel="GeoSphere AT" />);
        expect(screen.getByRole('button', { name: 'Heure par heure · GeoSphere AT' })).toBeTruthy();
    });

    it("sense el nom del model, l'enllaç diu només «Hora a hora»", () => {
        render(<HourlyForecastWidget lang="ca" data={[hour('19H', '')] as never} onOpenHighRes={() => {}} />);
        expect(screen.getByRole('button', { name: 'Hora a hora' })).toBeTruthy();
    });

    it('sense model d\'alta resolució, cap enllaç', () => {
        render(<HourlyForecastWidget lang="ca" data={[hour('19H', '')] as never} />);
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('sense dades a la tira, tampoc', () => {
        render(<HourlyForecastWidget lang="ca" data={[]} onOpenHighRes={() => {}} />);
        expect(screen.queryByRole('button')).toBeNull();
    });
});
