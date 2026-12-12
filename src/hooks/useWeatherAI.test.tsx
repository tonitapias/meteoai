// src/hooks/useWeatherAI.test.tsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const generateAIPrediction = vi.fn();
const getGeminiAnalysis = vi.fn();
const evaluateRulesRisk = vi.fn((..._args: unknown[]) => ({ risk_level: 'GREEN', hazard_type: 'NONE' }) as Record<string, unknown>);

vi.mock('../utils/aiContext', () => ({
    generateAIPrediction: (...args: unknown[]) => generateAIPrediction(...args),
}));
vi.mock('../services/geminiService', () => ({
    getGeminiAnalysis: (...args: unknown[]) => getGeminiAnalysis(...args),
    evaluateRulesRisk: (...args: unknown[]) => evaluateRulesRisk(...args),
}));

import { useWeatherAI, AI_SKELETON_GRACE_MS, AI_WAIT_MAX_MS } from './useWeatherAI';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';

const WEATHER = {
    current: { weather_code: 45, temperature_2m: 15 },
    hourly: { time: [] },
    daily: {},
    location: { latitude: 41.93, longitude: 2.25 },
} as unknown as ExtendedWeatherData;

describe('useWeatherAI — el codi de temps efectiu arriba a les dues IA', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        getGeminiAnalysis.mockReset().mockResolvedValue(null);
    });
    afterEach(() => { vi.useRealTimers(); });

    const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(600); }); };

    it('passa effectiveCode a la predicció local (5è paràmetre = 6è argument) i a Gemini', async () => {
        renderHook(() => useWeatherAI(WEATHER, null, 'ca', 'C', null, 3));
        await flush();

        // generateAIPrediction(current, daily, hourly, aqi, lang, effectiveCode, reliability, unit)
        expect(generateAIPrediction).toHaveBeenCalledTimes(1);
        expect(generateAIPrediction.mock.calls[0][5]).toBe(3);
        // getGeminiAnalysis(weatherData, lang, effectiveCode)
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
        expect(getGeminiAnalysis.mock.calls[0][2]).toBe(3);
    });

    it('sense effectiveCode, passa null (comportament anterior: codi brut)', async () => {
        renderHook(() => useWeatherAI(WEATHER, null, 'ca', 'C', null));
        await flush();
        expect(generateAIPrediction.mock.calls[0][5]).toBeNull();
        expect(getGeminiAnalysis.mock.calls[0][2]).toBeNull();
    });

    it('si el codi efectiu canvia (p.ex. la boira es confirma), l\'anàlisi es recalcula', async () => {
        const { rerender } = renderHook(
            ({ code }: { code: number | null }) => useWeatherAI(WEATHER, null, 'ca', 'C', null, code),
            { initialProps: { code: 3 as number | null } }
        );
        await flush();
        rerender({ code: 45 });
        await flush();

        expect(generateAIPrediction).toHaveBeenCalledTimes(2);
        expect(generateAIPrediction.mock.calls[1][5]).toBe(45);
    });

    it('passa el % efectiu de núvols a Gemini (5è paràmetre) perquè descrigui el cel com la capçalera', async () => {
        renderHook(() => useWeatherAI(WEATHER, null, 'ca', 'C', null, 2, 78));
        await flush();
        // getGeminiAnalysis(weatherData, lang, effectiveCode, aqiData, effectiveCloudCover)
        expect(getGeminiAnalysis.mock.calls[0][4]).toBe(78);
        // I a la predicció local (11è argument): ja no fa servir la cobertura total bruta del model.
        expect(generateAIPrediction.mock.calls[0][10]).toBe(78);
    });

    // Sense això, Gemini no sabia que la insígnia del costat deia "Pluja incerta" i escrivia "plourà".
    it("passa a Gemini l'acord entre models de la insígnia (7è paràmetre)", async () => {
        const reliability = { level: 'low', cause: 'rain', tempMarginC: null } as const;
        renderHook(() => useWeatherAI(WEATHER, null, 'ca', 'C', reliability, 2));
        await flush();
        // getGeminiAnalysis(weatherData, lang, effectiveCode, aqiData, effectiveCloudCover, lightning, reliability)
        expect(getGeminiAnalysis.mock.calls[0][6]).toBe(reliability);
    });

    it('només recalcula quan canvia la variant "molt ennuvolat", no a cada canvi del % de núvols', async () => {
        const { rerender } = renderHook(
            ({ clouds }: { clouds: number }) => useWeatherAI(WEATHER, null, 'ca', 'C', null, 2, clouds),
            { initialProps: { clouds: 72 } }
        );
        await flush();
        rerender({ clouds: 78 });   // segueix "molt ennuvolat"
        await flush();
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);

        rerender({ clouds: 60 });   // passa a "parcialment ennuvolat"
        await flush();
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(2);
        expect(getGeminiAnalysis.mock.calls[1][4]).toBe(60);
    });
});

// L'anàlisi s'espera 500 ms abans de cridar la IA. Abans, la clau es donava per "processada" en programar l'espera: si
// durant aquells 500 ms arribaven dades noves amb la mateixa clau (p. ex. un refresc), la neteja de l'efecte cancel·lava
// l'espera i el nou efecte ja no en programava cap altra. L'anàlisi no es feia mai i es quedava a la pantalla l'anterior
// (amb la seva insígnia), d'una altra consulta.
describe("useWeatherAI — l'espera de 500 ms no es perd", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        getGeminiAnalysis.mockReset().mockResolvedValue(null);
    });
    afterEach(() => { vi.useRealTimers(); });

    const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

    it("si arriben dades noves amb la mateixa clau durant l'espera, l'anàlisi es fa igualment (amb les dades noves)", async () => {
        const { rerender } = renderHook(
            ({ wd }: { wd: ExtendedWeatherData }) => useWeatherAI(wd, null, 'ca', 'C', null, 3),
            { initialProps: { wd: WEATHER } }
        );
        await advance(200);
        const refreshed = { ...WEATHER, current: { ...WEATHER.current } } as ExtendedWeatherData;
        rerender({ wd: refreshed });
        await advance(600);

        expect(generateAIPrediction).toHaveBeenCalledTimes(1);
        expect(generateAIPrediction.mock.calls[0][0]).toBe(refreshed.current);
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
        expect(getGeminiAnalysis.mock.calls[0][0]).toBe(refreshed);
    });

    it('un cop feta, la mateixa clau no es torna a analitzar', async () => {
        const { rerender } = renderHook(
            ({ wd }: { wd: ExtendedWeatherData }) => useWeatherAI(wd, null, 'ca', 'C', null, 3),
            { initialProps: { wd: WEATHER } }
        );
        await advance(600);
        rerender({ wd: { ...WEATHER } as ExtendedWeatherData });
        await advance(600);
        expect(generateAIPrediction).toHaveBeenCalledTimes(1);
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
    });

    it("la resposta de la IA d'una consulta anterior no s'aplica mentre la nova espera", async () => {
        let resolveOld: (v: unknown) => void = () => {};
        getGeminiAnalysis.mockReset()
            .mockImplementationOnce(() => new Promise(r => { resolveOld = r; }))
            .mockResolvedValue(null);
        const { result, rerender } = renderHook(
            ({ code }: { code: number }) => useWeatherAI(WEATHER, null, 'ca', 'C', null, code),
            { initialProps: { code: 3 } }
        );
        await advance(600);                 // la consulta vella ja espera la IA
        rerender({ code: 45 });             // consulta nova: comença la seva espera de 500 ms
        await act(async () => { resolveOld({ text: 'text vell', tips: [] }); });
        await advance(100);                 // encara dins l'espera de la nova

        expect(result.current.aiAnalysis?.text).not.toBe('text vell');
    });

    it("tornar a la clau ja analitzada durant l'espera d'una altra no la repeteix, i la seva IA sí que s'aplica", async () => {
        let resolveFirst: (v: unknown) => void = () => {};
        getGeminiAnalysis.mockReset()
            .mockImplementationOnce(() => new Promise(r => { resolveFirst = r; }))
            .mockResolvedValue(null);
        const { result, rerender } = renderHook(
            ({ code }: { code: number }) => useWeatherAI(WEATHER, null, 'ca', 'C', null, code),
            { initialProps: { code: 3 } }
        );
        await advance(600);
        rerender({ code: 45 });
        await advance(100);
        rerender({ code: 3 });              // torna a la primera abans que la segona arrenqui
        await act(async () => { resolveFirst({ text: 'text bo', tips: [] }); });
        await advance(600);

        expect(generateAIPrediction).toHaveBeenCalledTimes(1);
        expect(result.current.aiAnalysis?.text).toBe('text bo');
    });

    it("tornar a una clau quan a la pantalla ja hi ha l'anàlisi d'una altra: la IA vella no s'hi barreja, es refà", async () => {
        let resolveFirst: (v: unknown) => void = () => {};
        getGeminiAnalysis.mockReset()
            .mockImplementationOnce(() => new Promise(r => { resolveFirst = r; }))
            .mockResolvedValue(null);
        const { result, rerender } = renderHook(
            ({ code }: { code: number }) => useWeatherAI(WEATHER, null, 'ca', 'C', null, code),
            { initialProps: { code: 3 } }
        );
        await advance(600);
        rerender({ code: 45 });
        await advance(600);                 // la segona ja és a la pantalla
        rerender({ code: 3 });              // es torna a la primera: comença la seva espera
        await act(async () => { resolveFirst({ text: 'text vell', tips: [] }); });
        await advance(100);
        expect(result.current.aiAnalysis?.text).not.toBe('text vell');

        await advance(600);
        expect(generateAIPrediction).toHaveBeenCalledTimes(3);
        expect(generateAIPrediction.mock.calls[2][5]).toBe(3);
    });
});

describe('useWeatherAI — previsió desada (sense connexió o API caiguda)', () => {
    const SNAPSHOT = { ...WEATHER, offlineSnapshot: { savedAt: 1, issuedAt: '2026-09-27T09:00', distanceKm: null } } as ExtendedWeatherData;

    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        getGeminiAnalysis.mockReset().mockResolvedValue({ text: 'remota', tips: [], engine: 'gemini' });
    });
    afterEach(() => { vi.useRealTimers(); });

    const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(600); }); };

    it('només l\'anàlisi local: no es demana cap anàlisi nova sobre la previsió desada', async () => {
        const { result } = renderHook(() => useWeatherAI(SNAPSHOT, null, 'ca', 'C', null, 3));
        await flush();

        expect(generateAIPrediction).toHaveBeenCalledTimes(1);
        expect(getGeminiAnalysis).not.toHaveBeenCalled();
        expect(result.current.aiAnalysis?.text).toBe('local');
    });

    it('quan torna la previsió nova, l\'anàlisi remota es fa encara que la resta de la clau coincideixi', async () => {
        const { result, rerender } = renderHook(
            ({ data }: { data: ExtendedWeatherData }) => useWeatherAI(data, null, 'ca', 'C', null, 3),
            { initialProps: { data: SNAPSHOT } }
        );
        await flush();
        rerender({ data: WEATHER });
        await flush();

        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
        expect(result.current.aiAnalysis?.text).toBe('remota');
    });

    it('amb la previsió desada, l\'avís és el de les regles (no un AMBER per defecte)', async () => {
        evaluateRulesRisk.mockReturnValueOnce({ risk_level: 'GREEN', hazard_type: 'NONE' });
        const { result } = renderHook(() => useWeatherAI(SNAPSHOT, null, 'ca', 'C', null, 3));
        await flush();
        expect(result.current.aiAnalysis?.risk_level).toBe('GREEN');
        expect(result.current.aiAnalysis?.hazard_type).toBe('NONE');
    });
});

// Auditoria d'UX del 16/11/2026 (A3): l'anàlisi provisional no portava cap nivell i la insígnia posava "Avís precaució"
// per defecte. El resum local porta el de les regles, i la resposta de la IA el pot mantenir o pujar.
describe("useWeatherAI — l'avís del resum local surt de les regles", () => {
    const DETAIL = { level: 'AMBER', hazard: 'WIND', hour: '17:00', value: 62, threshold: 50, event: null };
    const LIGHTNING = { nearestKm: 12, bearingDeg: 45, observedAt: 1, intense: false, activeSlots: 1 };

    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        evaluateRulesRisk.mockClear();
    });
    afterEach(() => { vi.useRealTimers(); });

    const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(600); }); };

    it('si la IA no respon a temps, es veu el nivell, el perill i el detall de les regles', async () => {
        evaluateRulesRisk.mockReturnValue({ risk_level: 'AMBER', hazard_type: 'WIND', risk_detail: DETAIL });
        getGeminiAnalysis.mockReset().mockReturnValue(new Promise(() => {}));
        const { result } = renderHook(() => useWeatherAI(WEATHER, null, 'ca', 'C', null, 3, null, LIGHTNING as never));
        await flush();
        await act(async () => { await vi.advanceTimersByTimeAsync(AI_WAIT_MAX_MS); });

        expect(result.current.aiAnalysis).toMatchObject({ text: 'local', risk_level: 'AMBER', hazard_type: 'WIND', risk_detail: DETAIL });
        // Les mateixes dades, avís de pols i llamps que rep el tallafocs de la IA.
        expect(evaluateRulesRisk).toHaveBeenCalledWith(WEATHER, null, LIGHTNING);
        evaluateRulesRisk.mockReturnValue({ risk_level: 'GREEN', hazard_type: 'NONE' });
    });

    it('sense res a les regles, verd; si la IA no respon, es queda verd', async () => {
        getGeminiAnalysis.mockReset().mockResolvedValue(null);
        const { result } = renderHook(() => useWeatherAI(WEATHER, null, 'ca', 'C', null, 3));
        await flush();
        expect(result.current.aiAnalysis?.risk_level).toBe('GREEN');
    });
});

describe('useWeatherAI — detall del motiu', () => {
    const DETAIL = { level: 'AMBER', hazard: 'WIND', hour: '17:00', value: 62, threshold: 50, event: null };

    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
    });
    afterEach(() => { vi.useRealTimers(); });

    const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(600); }); };

    it("arriba a l'anàlisi, i una anàlisi nova sense detall no hereta el de l'anterior", async () => {
        getGeminiAnalysis.mockReset()
            .mockResolvedValueOnce({ text: 'vent', tips: [], risk_level: 'AMBER', hazard_type: 'WIND', risk_detail: DETAIL, engine: 'gemini' })
            .mockResolvedValueOnce({ text: 'pluja', tips: [], risk_level: 'AMBER', hazard_type: 'RAIN', engine: 'gemini' });
        const { result, rerender } = renderHook(
            ({ code }: { code: number }) => useWeatherAI(WEATHER, null, 'ca', 'C', null, code),
            { initialProps: { code: 3 } }
        );
        await flush();
        expect(result.current.aiAnalysis?.risk_detail).toEqual(DETAIL);

        rerender({ code: 61 });
        await flush();
        expect(result.current.aiAnalysis?.text).toBe('pluja');
        expect(result.current.aiAnalysis?.risk_detail).toBeUndefined();
    });
});

// Desfasament temporal del 24/11/2026: la clau no portava el dia. Amb l'app oberta i la mateixa situació, els refrescos
// de després de mitjanit no demanaven cap anàlisi nova, i el text d'ahir ("demà hi haurà ratxes") seguia a la pantalla
// quan aquell "demà" ja era avui.
describe('useWeatherAI — un altre dia, una altra anàlisi', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        getGeminiAnalysis.mockReset().mockResolvedValue(null);
    });
    afterEach(() => { vi.useRealTimers(); });

    const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(600); }); };
    /** La mateixa situació (boira, 15 °C, Girona) a una altra hora local, com un refresc de la previsió. */
    const at = (time: string) => ({ ...WEATHER, utc_offset_seconds: 3600, current: { ...WEATHER.current, time } }) as unknown as ExtendedWeatherData;

    it('un refresc del mateix dia no la repeteix, però el primer de l\'endemà sí', async () => {
        const { rerender } = renderHook(
            ({ wd }: { wd: ExtendedWeatherData }) => useWeatherAI(wd, null, 'ca', 'C', null, 45),
            { initialProps: { wd: at('2026-11-23T23:00') } }
        );
        await flush();
        rerender({ wd: at('2026-11-23T23:45') });
        await flush();
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);

        rerender({ wd: at('2026-11-24T00:00') });
        await flush();
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(2);
        expect((getGeminiAnalysis.mock.calls[1][0] as ExtendedWeatherData).current.time).toBe('2026-11-24T00:00');
    });
});

// En obrir l'app es veia primer el resum local (fet amb les regles) i, uns segons després, el text de la IA el
// substituïa: semblava que la previsió canviava sola. Ara, mentre la IA respon, la targeta mostra l'esquelet (anàlisi
// null), i el resum local només surt si la IA no respon.
describe("useWeatherAI — mentre la IA respon, l'esquelet (no el resum local)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        evaluateRulesRisk.mockReset().mockReturnValue({ risk_level: 'GREEN', hazard_type: 'NONE' });
    });
    afterEach(() => { vi.useRealTimers(); });

    const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
    /** Una resposta de la IA que arriba quan el test vol. */
    const deferred = () => {
        let resolve: (v: unknown) => void = () => {};
        const promise = new Promise(r => { resolve = r; });
        return { promise, resolve: (v: unknown) => act(async () => { resolve(v); }) };
    };
    /** Totes les anàlisis que el hook ha retornat, render a render. */
    const track = (code: { current: number }) => {
        const seen: (string | null)[] = [];
        const hook = renderHook(() => {
            const r = useWeatherAI(WEATHER, null, 'ca', 'C', null, code.current);
            seen.push(r.aiAnalysis ? r.aiAnalysis.text : null);
            return r;
        });
        return { ...hook, seen };
    };

    it('el resum local no es pinta mai abans del text de la IA', async () => {
        const ai = deferred();
        getGeminiAnalysis.mockReset().mockReturnValue(ai.promise);
        const { result, seen } = track({ current: 3 });
        await advance(600);
        await advance(3000);                 // la IA encara pensa
        expect(result.current.aiAnalysis).toBeNull();

        await ai.resolve({ text: 'remota', tips: [], risk_level: 'GREEN', hazard_type: 'NONE', engine: 'gemini' });
        expect(result.current.aiAnalysis).toMatchObject({ text: 'remota', engine: 'gemini' });
        expect(seen).not.toContain('local');
    });

    it('si la IA falla, surt el resum local amb el nivell de les regles', async () => {
        getGeminiAnalysis.mockReset().mockResolvedValue(null);
        evaluateRulesRisk.mockReturnValue({ risk_level: 'AMBER', hazard_type: 'WIND' });
        const { result } = track({ current: 3 });
        await advance(600);
        expect(result.current.aiAnalysis).toMatchObject({ text: 'local', risk_level: 'AMBER', hazard_type: 'WIND' });
    });

    it("l'escut d'emergència del worker (Gemini i Groq caiguts) no passa per davant del resum local", async () => {
        getGeminiAnalysis.mockReset().mockResolvedValue({
            text: 'Connexió perduda. Consulta la graella horària inferior.', tips: [{ category: 'HAZARD', text: 'Falla de telemetria IA.' }],
            risk_level: 'AMBER', hazard_type: 'NONE', engine: 'emergency',
        });
        const { result } = track({ current: 3 });
        await advance(600);
        expect(result.current.aiAnalysis).toMatchObject({ text: 'local', risk_level: 'GREEN', hazard_type: 'NONE' });
        expect(result.current.aiAnalysis?.engine).toBeUndefined();
    });

    it('si la IA triga massa, surt el resum local; si després arriba, la IA el substitueix', async () => {
        const ai = deferred();
        getGeminiAnalysis.mockReset().mockReturnValue(ai.promise);
        const { result } = track({ current: 3 });
        await advance(600);
        await advance(AI_WAIT_MAX_MS - 1000);
        expect(result.current.aiAnalysis).toBeNull();
        await advance(1000);
        expect(result.current.aiAnalysis?.text).toBe('local');

        await ai.resolve({ text: 'remota', tips: [], engine: 'groq' });
        expect(result.current.aiAnalysis).toMatchObject({ text: 'remota', engine: 'groq' });
    });

    it("una consulta nova que la cache contesta de seguida no fa parpellejar l'esquelet", async () => {
        getGeminiAnalysis.mockReset()
            .mockResolvedValueOnce({ text: 'primera', tips: [], engine: 'gemini' })
            .mockResolvedValueOnce({ text: 'segona', tips: [], engine: 'gemini' });
        const code = { current: 3 };
        const { result, rerender, seen } = track(code);
        await advance(600);
        expect(result.current.aiAnalysis?.text).toBe('primera');

        code.current = 45;
        rerender();
        await advance(600 + AI_SKELETON_GRACE_MS);
        expect(result.current.aiAnalysis?.text).toBe('segona');
        expect(seen.slice(seen.indexOf('primera'))).not.toContain(null);
    });

    it("una consulta nova que triga treu l'anàlisi anterior i posa l'esquelet", async () => {
        const second = deferred();
        getGeminiAnalysis.mockReset()
            .mockResolvedValueOnce({ text: 'primera', tips: [], engine: 'gemini' })
            .mockReturnValueOnce(second.promise);
        const code = { current: 3 };
        const { result, rerender } = track(code);
        await advance(600);
        expect(result.current.aiAnalysis?.text).toBe('primera');

        code.current = 45;
        rerender();
        await advance(500 + AI_SKELETON_GRACE_MS);
        expect(result.current.aiAnalysis).toBeNull();

        await second.resolve({ text: 'segona', tips: [], engine: 'gemini' });
        expect(result.current.aiAnalysis?.text).toBe('segona');
    });
});

describe("useWeatherAI — la qualitat de l'aire en camí", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        generateAIPrediction.mockReset().mockReturnValue({ text: 'local', tips: [], alerts: [], confidence: 'x', confidenceLevel: 'high' });
        getGeminiAnalysis.mockReset().mockResolvedValue(null);
    });
    afterEach(() => { vi.useRealTimers(); });

    const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
    const AQI = { current: { european_aqi: 31 } };
    type Props = { aqi: typeof AQI | null; settled: boolean };
    const render = (initialProps: Props) => renderHook(
        ({ aqi, settled }: Props) => useWeatherAI(WEATHER, aqi, 'ca', 'C', null, 3, null, null, true, settled),
        { initialProps }
    );

    it("l'anàlisi l'espera i, si arriba aviat, se'n fa una de sola, amb l'aire", async () => {
        const { rerender } = render({ aqi: null, settled: false });
        await advance(600);
        expect(getGeminiAnalysis).not.toHaveBeenCalled();

        rerender({ aqi: AQI, settled: true });
        await advance(600);
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
        expect(getGeminiAnalysis.mock.calls[0][3]).toBe(AQI);
    });

    it('si tarda massa, l\'anàlisi surt sense i es refà quan arriba', async () => {
        const { rerender } = render({ aqi: null, settled: false });
        await advance(2600);
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
        expect(getGeminiAnalysis.mock.calls[0][3]).toBeNull();

        rerender({ aqi: AQI, settled: true });
        await advance(600);
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(2);
        expect(getGeminiAnalysis.mock.calls[1][3]).toBe(AQI);
    });

    it('si falla, no es fa cap anàlisi de més', async () => {
        const { rerender } = render({ aqi: null, settled: false });
        await advance(600);
        rerender({ aqi: null, settled: true });
        await advance(600);
        await advance(5000);
        expect(getGeminiAnalysis).toHaveBeenCalledTimes(1);
    });
});
