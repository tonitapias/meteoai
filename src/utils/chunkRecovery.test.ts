import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AUTO_RELOAD_COOLDOWN_MS,
  AUTO_RELOAD_KEY,
  claimChunkReload,
  isChunkLoadError,
  isChunkReloadPending,
  resetChunkReloadForTests,
} from './chunkRecovery';

describe('isChunkLoadError', () => {
  it('reconeix els missatges de cada navegador i el del CSS de Vite', () => {
    const messages = [
      'Failed to fetch dynamically imported module: https://meteotoniai.com/assets/RadarModal-abc.js',
      'error loading dynamically imported module: https://meteotoniai.com/assets/RadarModal-abc.js',
      'Importing a module script failed.',
      "'text/html' is not a valid JavaScript MIME type.",
      'Unable to preload CSS for /assets/RadarModal-abc.css',
    ];
    for (const message of messages) {
      expect(isChunkLoadError(new TypeError(message))).toBe(true);
      expect(isChunkLoadError(message)).toBe(true);
    }
  });

  it("també l'error amb el nom ChunkLoadError", () => {
    const error = new Error('Loading chunk 12 failed');
    error.name = 'ChunkLoadError';
    expect(isChunkLoadError(error)).toBe(true);
  });

  it('no confon els altres errors amb un tros que falta', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'hourly')"))).toBe(false);
    expect(isChunkLoadError(new Error('Failed to fetch'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError({ message: 'Failed to fetch dynamically imported module' })).toBe(false);
  });
});

describe('claimChunkReload', () => {
  beforeEach(() => {
    resetChunkReloadForTests();
    window.sessionStorage.clear();
  });
  afterEach(() => {
    resetChunkReloadForTests();
    window.sessionStorage.clear();
  });

  it('la primera vegada recarrega i ho apunta', () => {
    expect(claimChunkReload({ now: 1_000_000, online: true })).toBe(true);
    expect(window.sessionStorage.getItem(AUTO_RELOAD_KEY)).toBe('1000000');
    expect(isChunkReloadPending()).toBe(true);
  });

  it('una sola vegada per pàgina, encara que fallin dues zones alhora', () => {
    expect(claimChunkReload({ now: 1_000_000, online: true })).toBe(true);
    expect(claimChunkReload({ now: 1_000_001, online: true })).toBe(false);
  });

  it('no torna a recarregar si ja ho ha fet fa poc (després de la recàrrega, si el tros encara falta)', () => {
    window.sessionStorage.setItem(AUTO_RELOAD_KEY, '1000000');
    expect(claimChunkReload({ now: 1_000_000 + AUTO_RELOAD_COOLDOWN_MS - 1, online: true })).toBe(false);
    expect(isChunkReloadPending()).toBe(false);
  });

  it("passada l'espera, sí", () => {
    window.sessionStorage.setItem(AUTO_RELOAD_KEY, '1000000');
    expect(claimChunkReload({ now: 1_000_000 + AUTO_RELOAD_COOLDOWN_MS, online: true })).toBe(true);
  });

  it("si el rellotge ha anat enrere, no es queda bloquejat", () => {
    window.sessionStorage.setItem(AUTO_RELOAD_KEY, '9000000');
    expect(claimChunkReload({ now: 1_000_000, online: true })).toBe(true);
  });

  it('sense connexió no recarrega: no hi guanyaria res', () => {
    expect(claimChunkReload({ now: 1_000_000, online: false })).toBe(false);
    expect(window.sessionStorage.getItem(AUTO_RELOAD_KEY)).toBeNull();
  });

  it("sense sessionStorage no recarrega: no hi hauria manera d'aturar un bucle", () => {
    expect(claimChunkReload({ now: 1_000_000, online: true, storage: null })).toBe(false);
  });

  it('si no es pot apuntar, tampoc', () => {
    const storage = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
    } as unknown as Storage;
    expect(claimChunkReload({ now: 1_000_000, online: true, storage })).toBe(false);
    expect(isChunkReloadPending()).toBe(false);
  });
});
