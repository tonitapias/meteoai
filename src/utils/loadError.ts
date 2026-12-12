// src/utils/loadError.ts
// Per què no ha arribat la previsió d'un lloc, per dir-ho a l'usuari (components/ErrorBanner.tsx). Abans l'avís deia
// sempre «No s'ha pogut carregar el temps.», fos quina fos la causa, i sense cap manera de tornar-ho a provar.

export type LoadErrorKind =
  /** El dispositiu diu que no té connexió. */
  | 'offline'
  /** Hi ha connexió, però la petició no ha arribat al servidor (xarxa, DNS, un bloquejador...). */
  | 'network'
  /** 429: Open-Meteo ha aturat les consultes una estona (quota). */
  | 'quota'
  /** 5xx: el servidor no respon com cal. */
  | 'server'
  /** S'ha esgotat el temps d'espera (fetchWithTimeout). */
  | 'timeout'
  /** Qualsevol altra cosa: un 4xx, dades que no es poden llegir... */
  | 'other';

// El missatge del fetch que no arriba enlloc: Chrome i Edge · Firefox · Safari.
const NETWORK_FAILURE = /Failed to fetch|NetworkError when attempting to fetch|Load failed|Network request failed/i;

const statusOf = (err: unknown): number | null => {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
};

export function classifyLoadError(
  err: unknown,
  online: boolean = typeof navigator === 'undefined' || navigator.onLine !== false,
): LoadErrorKind {
  // L'estat HTTP de weatherApi (HttpStatusError): el servidor ha respost, així que la connexió hi era.
  const status = statusOf(err);
  if (status === 429) return 'quota';
  if (status !== null && status >= 500) return 'server';
  if (status !== null) return 'other';
  if (!online) return 'offline';
  // Pel nom i no per `instanceof`: el fetch rebutja amb un DOMException (vegeu isAbortError a weatherApi.ts).
  if ((err as { name?: unknown } | null)?.name === 'AbortError') return 'timeout';
  if (err instanceof TypeError && NETWORK_FAILURE.test(err.message)) return 'network';
  return 'other';
}

/** Si tornar la connexió ho pot haver arreglat: llavors es torna a provar tot sol. */
export const retriesWhenOnline = (kind: LoadErrorKind): boolean =>
  kind === 'offline' || kind === 'network' || kind === 'timeout';
