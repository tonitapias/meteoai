import { describe, expect, it } from 'vitest';
import { parseElevatorClouds } from './useElevatorClouds';

describe('parseElevatorClouds', () => {
  it('llegeix les tres cobertures i treu la cota de neu de la isoterma de 0 °C', () => {
    const clouds = parseElevatorClouds({ current: { cloud_cover_low: 34, cloud_cover_mid: 0, cloud_cover_high: 9, freezing_level_height: 4230 } });
    expect(clouds).toEqual({ low: 34, mid: 0, high: 9, snowLevel: 3930 });
  });

  it('sense isoterma, sense cota de neu; sense alguna cobertura, res', () => {
    expect(parseElevatorClouds({ current: { cloud_cover_low: 10, cloud_cover_mid: 20, cloud_cover_high: 30 } })?.snowLevel).toBeNull();
    expect(parseElevatorClouds({ current: { cloud_cover_low: 10, cloud_cover_mid: null, cloud_cover_high: 30 } })).toBeNull();
    expect(parseElevatorClouds(null)).toBeNull();
    expect(parseElevatorClouds({ error: true, reason: 'quota' })).toBeNull();
  });

  it('amb inversió (terra glaçat i isoterma amunt) no dibuixa cap cota; amb la isoterma sota el terra, 0 m', () => {
    // Bucarest (83 m), 3-12-2026: -5 °C a terra i isoterma a 1.610 m, el sostre d'una capa càlida en altura.
    expect(parseElevatorClouds({ elevation: 83, current: { cloud_cover_low: 90, cloud_cover_mid: 0, cloud_cover_high: 0, freezing_level_height: 1610, temperature_2m: -5.1 } })?.snowLevel).toBeNull();
    // Kíev (169 m), 30-11-2026: ICON extrapola la isoterma a -120 m.
    expect(parseElevatorClouds({ elevation: 169, current: { cloud_cover_low: 40, cloud_cover_mid: 0, cloud_cover_high: 2, freezing_level_height: -120, temperature_2m: -7 } })?.snowLevel).toBe(0);
  });

  it('retalla els valors fora de 0–100 %', () => {
    expect(parseElevatorClouds({ current: { cloud_cover_low: 104, cloud_cover_mid: -3, cloud_cover_high: 50 } })).toMatchObject({ low: 100, mid: 0 });
  });
});
