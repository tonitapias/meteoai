import { lazy, Suspense } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/react';
import ErrorBoundary from './ErrorBoundary';
import { changeLanguage } from '../i18n';
import { AUTO_RELOAD_KEY, reloadPage, resetChunkReloadForTests } from '../utils/chunkRecovery';

vi.mock('@sentry/react', () => ({
  captureException: vi.fn(),
  flush: vi.fn(() => Promise.resolve(true)),
}));

vi.mock('../utils/chunkRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/chunkRecovery')>()),
  reloadPage: vi.fn(),
}));

const CHUNK_MESSAGE = 'Failed to fetch dynamically imported module: https://meteotoniai.com/assets/RadarModal-abc.js';

/** Un modal que no s'ha pogut baixar, com després d'una publicació. */
const brokenLazy = () => lazy(() => Promise.reject(new TypeError(CHUNK_MESSAGE)));

function Boom(): never {
  throw new TypeError("Cannot read properties of undefined (reading 'hourly')");
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    resetChunkReloadForTests();
    window.sessionStorage.clear();
    vi.mocked(reloadPage).mockClear();
    vi.mocked(Sentry.captureException).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    changeLanguage('ca');
    resetChunkReloadForTests();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("un tros de codi que no arriba: es recarrega sol un cop, en lloc de quedar en blanc", async () => {
    const Broken = brokenLazy();
    render(
      <ErrorBoundary scope="app">
        <Suspense fallback={null}><Broken /></Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText("Actualitzant l'app…")).toBeInTheDocument();
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button')).toBeNull();
    expect(window.sessionStorage.getItem(AUTO_RELOAD_KEY)).not.toBeNull();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: CHUNK_MESSAGE }),
      expect.objectContaining({ tags: { error_boundary: 'app', chunk_load: true, chunk_auto_reload: true } }),
    );
  });

  it('si ja ha recarregat fa poc, ho diu i deixa tornar a carregar a mà', async () => {
    window.sessionStorage.setItem(AUTO_RELOAD_KEY, String(Date.now() - 1000));
    const Broken = brokenLazy();
    render(
      <ErrorBoundary scope="app">
        <Suspense fallback={null}><Broken /></Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText('Cal tornar a carregar')).toBeInTheDocument();
    expect(screen.getByText(/No s'ha pogut baixar una part de l'app/)).toBeInTheDocument();
    expect(reloadPage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Torna a carregar/ }));
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('sense connexió no recarrega sol i diu per què', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const Broken = brokenLazy();
    render(
      <ErrorBoundary>
        <Suspense fallback={null}><Broken /></Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText(/perquè no hi ha connexió/)).toBeInTheDocument();
    expect(reloadPage).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Torna a carregar/ })).toBeInTheDocument();
  });

  it('dues zones que fallen alhora demanen una sola recàrrega', async () => {
    const A = brokenLazy();
    const B = brokenLazy();
    render(
      <>
        <ErrorBoundary><Suspense fallback={null}><A /></Suspense></ErrorBoundary>
        <ErrorBoundary><Suspense fallback={null}><B /></Suspense></ErrorBoundary>
      </>,
    );
    await waitFor(() => expect(screen.getAllByText("Actualitzant l'app…")).toHaveLength(2));
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
  });

  it("un error d'una targeta: Reintentar la torna a pintar, sense recarregar", () => {
    // Falla fins que «s'arregla» (p. ex. unes dades que arriben); React torna a provar el render un cop pel seu compte.
    let broken = true;
    function Flaky() {
      if (broken) throw new TypeError("Cannot read properties of undefined (reading 'hourly')");
      return <p>Targeta bona</p>;
    }
    render(<ErrorBoundary><Flaky /></ErrorBoundary>);
    expect(screen.getByText('Error del sistema')).toBeInTheDocument();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(screen.getByText('Targeta bona')).toBeInTheDocument();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it("l'app sencera aturada per un altre error: pantalla amb el missatge i Torna a carregar", () => {
    render(<ErrorBoundary scope="app"><Boom /></ErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('Alguna cosa no ha anat bé');
    expect(reloadPage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Torna a carregar/ }));
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(TypeError),
      expect.objectContaining({ tags: { error_boundary: 'app', chunk_load: false, chunk_auto_reload: false } }),
    );
  });

  it("en l'idioma de l'app", () => {
    changeLanguage('fr');
    const { unmount } = render(<ErrorBoundary scope="app"><Boom /></ErrorBoundary>);
    expect(screen.getByText('Un problème est survenu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recharger/ })).toBeInTheDocument();
    unmount();
    changeLanguage('es');
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByText('Error del sistema')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reintentar/ })).toBeInTheDocument();
  });
});
