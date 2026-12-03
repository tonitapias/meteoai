// src/components/current-weather/PlaceActions.test.tsx
// Auditoria d'Ara del 03/12/2026: l'estrella era al costat de «Hora a hora», amb la mateixa pell, i semblava part del botó
// del model; Compartir era a dalt, sol. Ara totes dues accions del lloc fan una sola peça a dalt de la targeta.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PlaceActions } from './PlaceActions';
import { TRANSLATIONS, type Language } from '../../translations';

const renderActions = (lang: Language, props: Partial<Parameters<typeof PlaceActions>[0]> = {}) => {
    const tr = TRANSLATIONS[lang];
    return render(
        <PlaceActions
            groupLabel={tr.placeActions}
            isFavorite={false}
            onToggleFavorite={() => {}}
            favoriteLabels={{ add: tr.addFavorite, remove: tr.removeFavorite }}
            onShare={() => {}}
            shareLabel={tr.share.button}
            {...props}
        />
    );
};

describe('PlaceActions: estrella i Compartir del lloc', () => {
    it('un grup amb nom i els dos botons, en aquest ordre', () => {
        const onToggleFavorite = vi.fn();
        const onShare = vi.fn();
        renderActions('ca', { onToggleFavorite, onShare });

        const group = screen.getByRole('group', { name: 'Aquest lloc' });
        const buttons = Array.from(group.querySelectorAll('button'));
        expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Afegir als favorits', 'Compartir aquest lloc']);

        fireEvent.click(buttons[0]);
        fireEvent.click(buttons[1]);
        expect(onToggleFavorite).toHaveBeenCalledTimes(1);
        expect(onShare).toHaveBeenCalledTimes(1);
    });

    it('desat: diu «Treure dels favorits», està premut i es torna ambre', () => {
        renderActions('ca', { isFavorite: true });
        const star = screen.getByRole('button', { name: TRANSLATIONS.ca.removeFavorite });
        expect(star).toHaveAttribute('aria-pressed', 'true');
        expect(star.className).toContain('text-amber-400');
        expect(screen.getByRole('group').className).toContain('border-amber-400/35');
    });

    it('sense onShare, només l\'estrella (i cap separador)', () => {
        renderActions('ca', { onShare: undefined });
        const group = screen.getByRole('group', { name: 'Aquest lloc' });
        expect(group.querySelectorAll('button')).toHaveLength(1);
        expect(group.children).toHaveLength(1);
    });

    it('44 px de tecla i focus visible als dos botons', () => {
        renderActions('ca');
        for (const button of screen.getAllByRole('button')) {
            expect(button.className).toContain('w-11');
            expect(button.className).toContain('h-11');
            expect(button.className).toContain('focus-visible:ring-2');
            expect(button).toHaveAttribute('type', 'button');
        }
    });

    it.each([
        ['ca', 'Aquest lloc'],
        ['es', 'Este lugar'],
        ['en', 'This place'],
        ['fr', 'Ce lieu'],
    ] as const)('%s: el nom del grup en l\'idioma de l\'app', (lang, label) => {
        renderActions(lang);
        expect(screen.getByRole('group', { name: label })).toBeTruthy();
        expect(screen.getByRole('button', { name: TRANSLATIONS[lang].share.button })).toBeTruthy();
    });
});
