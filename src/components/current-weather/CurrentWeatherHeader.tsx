import { Navigation, Zap, ShieldCheck, Mountain, MapPinOff, MapPinned, Route } from 'lucide-react';
import { locationTitleSize } from '../../utils/locationTitleSize';

/** Una posició rebuda amb un enllaç `origen=gps` (vegeu utils/placeLink.ts), amb els textos ja traduïts. */
export interface SharedPositionInfo {
  label: string;
  /** "41.98315, 2.82493" */
  coords: string;
  mapsUrl: string;
  directionsUrl: string;
  openLabel: string;
  directionsLabel: string;
}

interface CurrentWeatherHeaderProps {
  locationName?: string;
  country?: string;
  time?: string;
  date?: string;
  modelLabel: string | null;
  elevation?: number | null;
  /** Amb una posició rebuda, la insígnia del país diu "Posició compartida" i hi ha els botons de Google Maps. */
  sharedPosition?: SharedPositionInfo | null;
  /** Nom de l'altitud per al lector de pantalla (la insígnia només hi posa la muntanya i la xifra). */
  altitudeLabel?: string;
  /**
   * Al mòbil, la parella estrella + Compartir (PlaceActions) va a dalt a la dreta de la targeta, a l'alçada de les
   * insígnies: la fila els deixa l'espai i fa 44 px d'alt perquè el nom no hi passi per sota. A 768 px o més la parella
   * és a la cantonada de la columna de la dreta i aquí no cal res.
   */
  reserveActionsSpace?: boolean;
  /** Distintiu i explicació del model global (sense model regional). Abans només posava "MODEL GLOBAL", sense dir per què. */
  globalModelLabel?: string;
  globalModelHint?: string;
  /** El nom del model regional ja surt a la pàgina (botó «Hora a hora · AROME HD» del peu de l'evolució horària): aquí
   *  no es repeteix el distintiu (B7). */
  regionalBadgeElsewhere?: boolean;
}

// Botons de Google Maps: enllaços a una pestanya nova; 44 px d'alt (mida tàctil). Un al costat de l'altre si cada un té
// 8,5 rem; si no (320 px), un sota l'altre a tota l'amplada: abans hi quedaven "Obre a / Google / Maps" i "arribar- / hi".
const MAPS_LINK = "flex-1 basis-[8.5rem] min-w-0 flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-100 text-xs font-bold leading-tight text-center transition-colors active:scale-95";

export const CurrentWeatherHeader = ({
  locationName,
  country,
  time,
  date,
  modelLabel,
  elevation,
  sharedPosition = null,
  altitudeLabel = 'Altitud',
  reserveActionsSpace = false,
  globalModelLabel = 'Model global',
  globalModelHint,
  regionalBadgeElsewhere = false,
}: CurrentWeatherHeaderProps) => {
  
  // DOCTRINA RISC ZERO: Validació estricta i fallbacks absoluts
  const isValidElevation = typeof elevation === 'number' && !isNaN(elevation);
  const safeElevation = isValidElevation ? Math.round(elevation) : '--';
  const safeLocation = locationName && locationName.trim() !== '' ? locationName : 'UBICACIÓ DESCONEGUDA';
  const safeCountry = country && country.trim() !== '' ? country : '--';
  const safeTime = time || '--:--';
  const safeDate = date || '--/--/----';

  // L'altitud va dins del distintiu del lloc ("ESPANYA · 25 M"): abans era el tercer element de la fila de l'hora i, a
  // 320 px, baixava sola a una segona línia i hi deixava un separador penjat. Amb una posició rebuda, va al costat de les
  // coordenades: "Posició compartida" ja omple el distintiu i, a 320 px, la xifra s'hi partia ("78 / M").
  const altitudePart = isValidElevation ? (
    <span className="flex items-center gap-1.5 whitespace-nowrap" title={altitudeLabel}>
      <span aria-hidden="true" className="text-white/25">·</span>
      <Mountain aria-hidden="true" className="w-3 h-3 text-slate-400" />
      <span className="sr-only">{altitudeLabel} </span>
      <span className="tabular-nums text-slate-300">{safeElevation} m</span>
    </span>
  ) : null;

  return (
    <div className="flex justify-between items-start w-full relative z-10">
      <div className="flex flex-col gap-1 w-full">

        {/* Insígnies de dalt (Spatial UI). Poden passar a dues línies ("Posició compartida" amb un model de nom llarg a
            320 px). Al mòbil deixen lloc a la parella estrella + Compartir, que hi va a la dreta (vegeu PlaceActions). */}
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 mb-1 ${reserveActionsSpace ? 'min-h-[44px] pr-[100px] md:min-h-0 md:pr-0' : ''}`}>
          {sharedPosition ? (
            // No és un lloc qualsevol: és on era qui ha enviat l'enllaç.
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border bg-cyan-500/10 border-cyan-500/40 shadow-[inset_0_1px_4px_rgba(34,211,238,0.15)] text-[10px] font-mono font-black tracking-widest uppercase">
              <MapPinned className="w-3 h-3 text-cyan-300" aria-hidden="true" />
              <span className="text-cyan-100">
                {sharedPosition.label}
              </span>
            </div>
          ) : (
          // Un nom de país llarg amb l'altitud pot fer dues línies dins del distintiu (al mòbil, la dreta és de PlaceActions).
          <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-2.5 py-1 rounded-md border shadow-[inset_0_1px_4px_rgba(255,255,255,0.1)] text-[10px] font-mono font-black tracking-widest uppercase transition-colors duration-500 ${safeCountry !== '--' ? 'bg-[#0f111a]/80 border-white/10' : 'bg-slate-900/50 border-slate-700/50'}`}>
            {safeCountry !== '--' ? (
                <Navigation className="w-3 h-3 text-indigo-400 drop-shadow-[0_0_5px_rgba(129,140,248,0.5)]" />
            ) : (
                <MapPinOff className="w-3 h-3 text-slate-400" />
            )}
            <span className={`transition-colors duration-500 ${safeCountry !== '--' ? 'text-indigo-200' : 'text-slate-400'}`}>
              {safeCountry}
            </span>
            {altitudePart}
          </div>
          )}
          
          {/* Un sol distintiu del model a Ara: abans "AROME HD" sortia aquí, al botó i a la franja de 24 h (auditoria
              d'UX del 16/11/2026, B7). */}
          {modelLabel ? (regionalBadgeElsewhere ? null : (
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 shadow-[inset_0_1px_4px_rgba(16,185,129,0.2)] text-[10px] font-mono font-black text-emerald-400 tracking-widest uppercase transition-all duration-300">
              <Zap className="w-3 h-3 drop-shadow-[0_0_8px_rgba(52,211,153,0.8)]" /> {modelLabel}
            </span>
          )) : (
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/30 shadow-[inset_0_1px_4px_rgba(99,102,241,0.2)] text-[10px] font-mono font-black text-indigo-400 tracking-widest uppercase transition-all duration-300">
              <ShieldCheck className="w-3 h-3 drop-shadow-[0_0_8px_rgba(129,140,248,0.8)]" /> {globalModelLabel}
            </span>
          )}
        </div>

        {/* Sense model regional, una frase diu per què la previsió surt dels globals (auditoria d'UX del 16/11/2026, M4). */}
        {!modelLabel && globalModelHint && (
          <p className="text-[11px] font-medium leading-snug text-slate-400 max-w-prose">{globalModelHint}</p>
        )}

        {/* Títol / Nom de la ubicació: el títol principal de la pàgina (h1). Abans ho era la temperatura i la ciutat era
            un h2 (auditoria d'UX del 16/11/2026, B12). La mida, segons la paraula més llarga (utils/locationTitleSize);
            break-words queda només per a un nom que ni així hi càpiga. */}
        <h1 className={`${locationTitleSize(safeLocation)} font-black uppercase tracking-tighter leading-[0.9] drop-shadow-xl break-words mt-1 transition-colors duration-700 ${safeLocation !== 'UBICACIÓ DESCONEGUDA' ? 'text-white' : 'text-slate-400'}`}>
          {safeLocation}
        </h1>

        {/* Dades Temporals: l'hora i la data (l'altitud és a la insígnia del lloc) */}
        <div className="flex items-center flex-wrap gap-x-4 gap-y-2 mt-3">
          <span className={`text-2xl font-mono font-medium tracking-tight transition-colors duration-500 ${safeTime !== '--:--' ? 'text-white drop-shadow-md' : 'text-slate-600'}`}>
            {safeTime}
          </span>
          
          <div className={`h-4 w-px transition-colors duration-500 ${safeTime !== '--:--' || safeDate !== '--/--/----' ? 'bg-white/10' : 'bg-slate-800'}`}></div>
          
          <span className={`text-sm font-bold uppercase tracking-wider transition-colors duration-500 ${safeDate !== '--/--/----' ? 'text-slate-400' : 'text-slate-600'}`}>
            {safeDate}
          </span>
        </div>

        {/* Posició rebuda: les coordenades (es poden copiar o dictar) i com anar-hi. data-sentry-block: els enllaços porten
            la posició exacta i Sentry Replay no els grava (vegeu utils/telemetryPrivacy.ts). */}
        {sharedPosition && (
          <div className="flex flex-col gap-2 mt-4" data-sentry-block>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-mono font-bold tabular-nums text-cyan-100 select-all">{sharedPosition.coords}</span>
              {isValidElevation && (
                <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-mono font-bold tabular-nums text-slate-300" title={altitudeLabel}>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <Mountain aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                  <span className="sr-only">{altitudeLabel} </span>
                  <span>{safeElevation} m</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={sharedPosition.mapsUrl} target="_blank" rel="noopener noreferrer" className={MAPS_LINK}>
                <MapPinned className="w-4 h-4 shrink-0 text-cyan-300" aria-hidden="true" />
                <span>{sharedPosition.openLabel}</span>
              </a>
              <a href={sharedPosition.directionsUrl} target="_blank" rel="noopener noreferrer" className={MAPS_LINK}>
                <Route className="w-4 h-4 shrink-0 text-cyan-300" aria-hidden="true" />
                <span>{sharedPosition.directionsLabel}</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};