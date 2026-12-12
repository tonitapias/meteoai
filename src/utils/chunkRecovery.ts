// src/utils/chunkRecovery.ts
// Els trossos de codi que l'app baixa a demanda (React.lazy, import()) porten una empremta del contingut al nom. Després
// d'una publicació, una pàgina que ja era oberta demana els d'abans, que ja no són al servidor: l'import() falla i, sense
// res que ho reculli, React desmunta tot l'arbre i deixa la pantalla en blanc. Tornar a carregar la pàgina porta
// l'index.html nou, amb els noms nous. També fallen sense connexió (si el service worker encara no els tenia) o si un
// bloquejador en talla un; llavors recarregar no hi fa res, i el comptador d'aquí evita entrar en un bucle.

// Chrome i Edge · Firefox · Safari · Safari amb un fitxer que no és JavaScript · el CSS d'un tros (Vite).
const CHUNK_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type|Unable to preload CSS/i;

/** Si l'error és el d'un tros de codi que no s'ha pogut baixar. */
export function isChunkLoadError(error: unknown): boolean {
  if (error instanceof Error) return error.name === 'ChunkLoadError' || CHUNK_ERROR.test(error.message);
  return typeof error === 'string' && CHUNK_ERROR.test(error);
}

/** On es desa (per pestanya, sobreviu a la recàrrega) l'última recàrrega automàtica. */
export const AUTO_RELOAD_KEY = 'meteoai_chunk_reload_at';
/** Com a molt una recàrrega automàtica cada 10 minuts: si la primera no ho ha arreglat, una altra tampoc. */
export const AUTO_RELOAD_COOLDOWN_MS = 10 * 60 * 1000;

export interface ChunkReloadEnv {
  now?: number;
  online?: boolean;
  /** null: el navegador no deixa fer servir sessionStorage. */
  storage?: Storage | null;
}

const sessionStore = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

// Diverses zones poden fallar alhora (dues targetes, o una targeta i un modal): la primera demana la recàrrega i les
// altres només l'esperen.
let pending = false;

/** Si ja s'ha demanat una recàrrega automàtica en aquesta pàgina. */
export const isChunkReloadPending = (): boolean => pending;

/**
 * Decideix si toca tornar a carregar la pàgina tota sola i, si toca, ho apunta. No ho fa sense connexió (no hi guanyaria
 * res), ni si ja s'ha fet fa poc, ni si no es pot apuntar (sense memòria no hi hauria manera d'aturar un bucle).
 */
export function claimChunkReload(env: ChunkReloadEnv = {}): boolean {
  if (pending) return false;
  const online = env.online ?? (typeof navigator === 'undefined' || navigator.onLine !== false);
  if (!online) return false;
  const storage = env.storage === undefined ? sessionStore() : env.storage;
  if (!storage) return false;
  const now = env.now ?? Date.now();
  try {
    const last = Number(storage.getItem(AUTO_RELOAD_KEY));
    if (last > 0 && now >= last && now - last < AUTO_RELOAD_COOLDOWN_MS) return false;
    storage.setItem(AUTO_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  pending = true;
  return true;
}

export function reloadPage(): void {
  window.location.reload();
}

/** Només per als tests: oblida la recàrrega demanada en aquesta pàgina. */
export function resetChunkReloadForTests(): void {
  pending = false;
}
