import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ErrorBanner from './ErrorBanner';
import { TRANSLATIONS } from '../translations';

const CA = TRANSLATIONS.ca.loadError;

describe('ErrorBanner', () => {
  it('diu per què no ha arribat la previsió, amb el títol traduït', () => {
    render(<ErrorBanner kind="quota" text={CA} onRetry={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent("No s'ha pogut carregar el temps");
    expect(screen.getByText(/ha rebut massa consultes/)).toBeInTheDocument();
  });

  it('en cada idioma, sense res en català', () => {
    for (const lang of ['es', 'en', 'fr'] as const) {
      const text = TRANSLATIONS[lang].loadError;
      const { unmount } = render(<ErrorBanner kind="server" text={text} onRetry={() => {}} />);
      expect(screen.getByRole('alert')).toHaveTextContent(text.title);
      expect(screen.getByRole('alert')).toHaveTextContent(text.server);
      expect(screen.getByRole('button', { name: text.retry })).toBeInTheDocument();
      expect(screen.getByRole('alert')).not.toHaveTextContent(/Atenció|No s'ha pogut/);
      unmount();
    }
  });

  it('«Torna-ho a provar» torna a demanar el lloc', () => {
    const onRetry = vi.fn();
    render(<ErrorBanner kind="server" text={CA} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Torna-ho a provar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('sense connexió, es torna a provar tot sol quan torna', () => {
    const onRetry = vi.fn();
    const { unmount } = render(<ErrorBanner kind="offline" text={CA} onRetry={onRetry} />);
    expect(screen.getByText(/No hi ha connexió a internet/)).toBeInTheDocument();
    window.dispatchEvent(new Event('online'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    unmount();
    window.dispatchEvent(new Event('online'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('amb la quota o el servidor, tornar la connexió no hi fa res: només el botó', () => {
    const onRetry = vi.fn();
    render(<ErrorBanner kind="quota" text={CA} onRetry={onRetry} />);
    window.dispatchEvent(new Event('online'));
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('sense onRetry no hi ha botó', () => {
    render(<ErrorBanner kind="other" text={CA} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
