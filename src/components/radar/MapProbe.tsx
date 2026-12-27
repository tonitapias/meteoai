// src/components/radar/MapProbe.tsx
// El punt que deixa un toc al mapa i la seva etiqueta, amb una o dues files:
// - a dalt, el valor d'allà, a les capes que en tenen (temperatura, vent, pluja prevista): «8°» amb el model i l'hora, o
//   «23 km/h» amb d'on ve. Tocar-lo treu el punt;
// - a baix, a totes les capes, «Previsió · Pica d'Estats»: tanca el mapa i obre Ara en aquell punt.
// És un marcador de Mapbox, que el segueix en moure, acostar o inclinar el mapa; el contingut el pinta React dins
// l'element del marcador.
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import mapboxgl from 'mapbox-gl';
import { ArrowUp, ChevronRight } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { readStorage } from '../../utils/safeStorage';
import type { WeatherUnit } from '../../utils/formatters';
import { surfaceTempRgb } from '../../utils/surfaceTemperature';
import { windRgb } from '../../utils/windField';
import { probeMainText, probeSubText, rainPeriodText, type MapProbeValue, type ProbePlacement } from '../../utils/mapProbe';
import { rainForecastColor, type RainForecastTheme } from '../../utils/rainForecast';

interface MapProbeProps {
  mapRef: MutableRefObject<mapboxgl.Map | null>;
  /** Mapa nou (pèrdua de context WebGL): el marcador s'hi torna a posar. */
  webglKey: number;
  point: { lng: number; lat: number };
  placement: ProbePlacement;
  /** La capa que es veu té un valor per a cada punt. Si no (núvols, radar en directe...), només hi ha el botó. */
  hasValue: boolean;
  /** undefined: encara no es pot llegir (la capa carrega); null: sense dada en aquest punt. */
  value: MapProbeValue | null | undefined;
  formatTime: (sec: number) => string;
  onRemove: () => void;
  /** El topònim del punt; null o undefined (encara es busca): «Previsió d'aquí». */
  placeName: string | null | undefined;
  /** Obre la previsió del punt. Sense, no hi ha botó. */
  onOpen?: () => void;
  /** Els colors de la pluja prevista que porta el mapa. */
  rainTheme?: RainForecastTheme;
}
const DRY_COLOR = '#475569';

const rgb = ([r, g, b]: [number, number, number]) => `rgb(${r}, ${g}, ${b})`;
// Esdeveniments que no han d'arribar al mapa des de l'etiqueta (no el mou, no hi deixa un punt nou ni l'acosta).
const STOPPED = ['mousedown', 'touchstart', 'click', 'dblclick'] as const;

const ALIGN: Record<ProbePlacement['align'], string> = { left: '-left-3.5', center: 'left-1/2 -translate-x-1/2', right: '-right-3.5' };
const ROW = 'w-full flex items-center text-left whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-300/90';

export function MapProbe({ mapRef, webglKey, point, placement, hasValue, value, formatTime, onRemove, placeName, onOpen, rainTheme = 'dark' }: MapProbeProps) {
  const { t, lang } = useTranslation();
  // La unitat de l'app (°C o °F), com la desa usePreferences; només es llegeix (el radar no la pot canviar).
  const [unit] = useState<WeatherUnit>(() => (readStorage('meteoai_unit') === 'F' ? 'F' : 'C'));
  const [element] = useState(() => document.createElement('div'));
  const markerRef = useRef<mapboxgl.Marker | null>(null);
  const onRemoveRef = useRef(onRemove);
  const onOpenRef = useRef(onOpen);
  useEffect(() => { onRemoveRef.current = onRemove; onOpenRef.current = onOpen; }, [onRemove, onOpen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const marker = new mapboxgl.Marker({ element, anchor: 'center' }).setLngLat([point.lng, point.lat]).addTo(map);
    markerRef.current = marker;
    // Escoltadors natius: Mapbox escolta al seu contenidor, que és dins l'arrel de React; un stopPropagation de React
    // hi arribaria tard. Per això els tocs a l'etiqueta també es fan aquí (un clic o Enter als seus botons).
    const onEvent = (e: Event) => {
      e.stopPropagation();
      if (e.type !== 'click') return;
      const button = (e.target as Element | null)?.closest?.('button');
      if (button?.dataset.action === 'remove') onRemoveRef.current();
      else if (button?.dataset.action === 'open') onOpenRef.current?.();
    };
    STOPPED.forEach((type) => element.addEventListener(type, onEvent));
    return () => {
      STOPPED.forEach((type) => element.removeEventListener(type, onEvent));
      marker.remove();
      markerRef.current = null;
    };
    // El punt es mou amb setLngLat (efecte de sota): no cal refer el marcador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element, mapRef, webglKey]);

  useEffect(() => {
    markerRef.current?.setLngLat([point.lng, point.lat]);
  }, [point.lng, point.lat]);

  const main = value ? probeMainText(value, unit, lang, t('timeBarDry', 'Sec')) : null;
  const time = !value ? '' : value.kind === 'rain' ? rainPeriodText(value.validSec, value.hours, formatTime) : formatTime(value.validSec);
  const sub = value ? probeSubText(value, time, lang, t('probeGust', 'Ratxa')) : null;
  const swatch = !value ? null
    : value.kind === 'rain' ? rainForecastColor(value.mmPerHour, rainTheme) ?? DRY_COLOR
      : rgb(value.kind === 'temperature' ? surfaceTempRgb(value.celsius, value.level) : windRgb(value.kmh));
  const text = value === null ? t('probeNoData', 'Sense dades')
    : value === undefined ? t('probeLoading', 'Carregant…')
      : `${main} · ${sub}`;

  const forecast = t('probeForecast', 'Previsió');
  const openText = placeName ? `${forecast}: ${placeName}` : t('probeForecastHere', 'Previsió d\'aquí');

  return (
    <>
      {createPortal(
        <div className="relative w-0 h-0">
          <span
            aria-hidden="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none rounded-full bg-white border-[3px] border-slate-950 shadow-[0_1px_6px_rgba(0,0,0,0.7)]"
          />
          {/* L'etiqueta surt de seguida, també mentre es llegeix el valor o es busca el nom: es veu que el toc ha anat bé. */}
          <div className={`absolute ${placement.below ? 'top-3' : 'bottom-3'} ${ALIGN[placement.align]} rounded-xl bg-slate-950/90 border border-white/20 shadow-[0_4px_16px_rgba(0,0,0,0.6)] overflow-hidden divide-y divide-white/10`}>
            {hasValue && (
              <button
                type="button"
                data-testid="map-probe"
                data-action="remove"
                aria-busy={value === undefined}
                aria-label={`${text}. ${t('probeRemove', 'Treu el valor')}`}
                title={t('probeRemove', 'Treu el valor')}
                className={`${ROW} gap-2 pl-2 pr-3 py-1.5`}
              >
                {value && swatch ? (
                  <>
                    <span aria-hidden="true" className="w-6 h-6 shrink-0 rounded-full flex items-center justify-center ring-1 ring-white/30" style={{ background: swatch }}>
                      {value.kind === 'wind' && value.fromDeg !== null && (
                        // La fletxa va cap on bufa (d'on ve + 180°), com les partícules.
                        <ArrowUp className="w-4 h-4 text-slate-950" strokeWidth={3} style={{ transform: `rotate(${value.fromDeg + 180}deg)` }} />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[17px] font-black leading-none text-white">{main}</span>
                      <span className="block mt-0.5 text-[11px] leading-tight font-mono text-slate-300">{sub}</span>
                    </span>
                  </>
                ) : (
                  <span className="text-xs font-semibold text-slate-300">{text}</span>
                )}
              </button>
            )}
            {onOpen && (
              <button
                type="button"
                data-testid="map-probe-open"
                data-action="open"
                aria-label={openText}
                className={`${ROW} gap-2.5 min-h-[44px] pl-3 pr-2 hover:bg-white/5 active:bg-white/10`}
              >
                <span className="min-w-0 flex-1">
                  {placeName ? (
                    <>
                      <span className="block text-[10px] leading-tight font-mono uppercase tracking-wider text-slate-400">{forecast}</span>
                      <span className="block max-w-[13rem] truncate text-sm leading-tight font-extrabold text-cyan-300">{placeName}</span>
                    </>
                  ) : (
                    <span className="block text-sm leading-tight font-extrabold text-cyan-300">{openText}</span>
                  )}
                </span>
                <ChevronRight aria-hidden="true" className="w-[18px] h-[18px] shrink-0 text-cyan-300" strokeWidth={2.6} />
              </button>
            )}
          </div>
        </div>,
        element
      )}
      {/* Per al lector de pantalla: el valor i el lloc en sortir o canviar (el punt no es pot posar amb el teclat). */}
      <span role="status" className="sr-only">{[hasValue && text, onOpen && placeName].filter(Boolean).join('. ')}</span>
    </>
  );
}
