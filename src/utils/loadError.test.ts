import { describe, expect, it } from 'vitest';
import { classifyLoadError, retriesWhenOnline } from './loadError';

const httpError = (status: number) => Object.assign(new Error(`API Error: ${status}`), { status });

describe('classifyLoadError', () => {
  it('pel codi HTTP: 429 és la quota, 5xx el servidor, un altre 4xx «altres»', () => {
    expect(classifyLoadError(httpError(429), true)).toBe('quota');
    expect(classifyLoadError(httpError(500), true)).toBe('server');
    expect(classifyLoadError(httpError(503), true)).toBe('server');
    expect(classifyLoadError(httpError(400), true)).toBe('other');
  });

  it('el servidor ha respost: no és «sense connexió» encara que el navegador ho cregui', () => {
    expect(classifyLoadError(httpError(429), false)).toBe('quota');
  });

  it('sense connexió declarada', () => {
    expect(classifyLoadError(new TypeError('Failed to fetch'), false)).toBe('offline');
  });

  it('el fetch que no arriba enlloc, en cada navegador', () => {
    expect(classifyLoadError(new TypeError('Failed to fetch'), true)).toBe('network');
    expect(classifyLoadError(new TypeError('NetworkError when attempting to fetch resource.'), true)).toBe('network');
    expect(classifyLoadError(new TypeError('Load failed'), true)).toBe('network');
  });

  it("el temps d'espera esgotat (AbortError, també si no és un Error)", () => {
    expect(classifyLoadError({ name: 'AbortError', message: 'signal is aborted without reason' }, true)).toBe('timeout');
  });

  it('dades que no es poden llegir o errors desconeguts', () => {
    expect(classifyLoadError(new SyntaxError('Unexpected token < in JSON'), true)).toBe('other');
    expect(classifyLoadError(new TypeError("Cannot read properties of undefined (reading 'hourly')"), true)).toBe('other');
    expect(classifyLoadError(null, true)).toBe('other');
  });
});

describe('retriesWhenOnline', () => {
  it('només quan tornar la connexió ho pot haver arreglat', () => {
    expect(retriesWhenOnline('offline')).toBe(true);
    expect(retriesWhenOnline('network')).toBe(true);
    expect(retriesWhenOnline('timeout')).toBe(true);
    expect(retriesWhenOnline('quota')).toBe(false);
    expect(retriesWhenOnline('server')).toBe(false);
    expect(retriesWhenOnline('other')).toBe(false);
  });
});
