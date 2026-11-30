// src/utils/nasaNoData.ts
// El negre "sense dades" de la Foto NASA del radar (layer-nasa-real, vegeu nasaTrueColorSource.ts). On el satèl·lit no
// hi va veure res, GIBS no deixa la tessel·la transparent: hi posa negre pur. Sobretot és la foscor de l'hivern a l'hora
// de pas del NOAA-20 (cap a les 13:30 solars), que creix amb l'estació: el 30-09 no n'hi havia, el 29-11 arribava fins a
// uns 56° N (Dinamarca), amb la vora esglaonada de les òrbites. Als zooms baixos (z1–z3) hi ha tessel·les negres senceres.
//
// El mar obert també és molt fosc (al Pacífic sud, a z1, fins a (0, 0, 10)): per no foradar-lo, el negre s'esborra a
// partir de taques de negre pur (cap canal per sobre de NO_DATA_MAX, i tots els veïns també), que el mar no fa mai. Des
// d'aquí s'estén pel gairebé negre que hi està connectat (el soroll que el JPEG hi escampa a prop de la vora, fins a
// NOISE_MAX), i la vora fosca de després s'esvaeix. El mar fosc enmig de la foto no es toca.
// Valors mesurats el 30-11-2026 sobre tessel·les reals de z1 a z6 (negre, mar obert, vora de la nit polar).

/** Canal més alt d'un píxel de negre pur: el de GIBS, amb el soroll del JPEG lluny de la vora, no en passa. */
export const NO_DATA_MAX = 3;
/** Canal més alt del soroll del JPEG dins el negre, a tocar de la vora (hi arriba a 11). */
export const NOISE_MAX = 12;
/** Canal més alt a partir del qual un píxel de la vora del negre queda opac: per sota, s'esvaeix de mica en mica. */
export const EDGE_OPAQUE = 40;
/** Amplada de la vora (px) que s'esvaeix, comptada des del negre. */
export const EDGE_PX = 2;

/** Com era la tessel·la: sense negre, amb negre (ara transparent) o negra del tot. */
export type NoDataCoverage = 'none' | 'some' | 'all';

// Memòria de treball, reaprofitada d'una tessel·la a l'altra (el càlcul és síncron: no se'n fan dos alhora).
let scratch: { n: number; level: Uint8Array; a: Uint8Array; b: Uint8Array; c: Uint8Array; tmp: Uint8Array; stack: Int32Array } | null = null;
function scratchFor(n: number) {
  if (scratch?.n !== n) {
    scratch = { n, level: new Uint8Array(n), a: new Uint8Array(n), b: new Uint8Array(n), c: new Uint8Array(n), tmp: new Uint8Array(n), stack: new Int32Array(n) };
  }
  return scratch;
}

/** Erosió 3×3 (a `out`): queda 1 on el píxel i els vuit veïns són 1. Fora de la tessel·la compta com a 1. */
function erode3(src: Uint8Array, width: number, height: number, out: Uint8Array, tmp: Uint8Array): void {
  for (let row = 0; row < width * height; row += width) {
    const last = row + width - 1;
    if (width === 1) {
      tmp[row] = src[row];
      continue;
    }
    tmp[row] = src[row] & src[row + 1];
    for (let i = row + 1; i < last; i++) tmp[i] = src[i - 1] & src[i] & src[i + 1];
    tmp[last] = src[last - 1] & src[last];
  }
  const n = width * height;
  if (height === 1) {
    out.set(tmp.subarray(0, n));
    return;
  }
  for (let i = 0; i < width; i++) out[i] = tmp[i] & tmp[i + width];
  for (let i = width; i < n - width; i++) out[i] = tmp[i - width] & tmp[i] & tmp[i + width];
  for (let i = n - width; i < n; i++) out[i] = tmp[i - width] & tmp[i];
}

/** Dilatació quadrada de radi `r` (a `out`): queda 1 on hi ha algun 1 a `r` px o menys. Fora compta com a 0. */
function dilate(src: Uint8Array, width: number, height: number, r: number, out: Uint8Array, tmp: Uint8Array): void {
  const n = width * height;
  // Desplaçaments d'1 a r px, cap a cada costat: bucles sobre memòria seguida, sense condicions a dins.
  tmp.set(src.subarray(0, n));
  for (let k = 1; k <= Math.min(r, width - 1); k++) {
    for (let row = 0; row < n; row += width) {
      const end = row + width;
      for (let i = row; i < end - k; i++) tmp[i] |= src[i + k];
      for (let i = row + k; i < end; i++) tmp[i] |= src[i - k];
    }
  }
  out.set(tmp.subarray(0, n));
  for (let k = 1; k <= Math.min(r, height - 1); k++) {
    const off = k * width;
    for (let i = 0; i < n - off; i++) out[i] |= tmp[i + off];
    for (let i = off; i < n; i++) out[i] |= tmp[i - off];
  }
}

/**
 * Fa transparent, en el lloc, el negre sense dades d'una tessel·la RGBA. Amb 'none' els píxels no han canviat; amb
 * 'all', la tessel·la era negra (o transparent) del tot i no cal pintar-la.
 */
export function clearNoData(data: Uint8ClampedArray, width: number, height: number): NoDataCoverage {
  const n = width * height;
  const { level, a: black, b: region, c: inner, tmp, stack } = scratchFor(n);

  // Canal més alt de cada píxel (un de transparent compta com a negre).
  let blackCount = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    let max = r > g ? r : g;
    if (b > max) max = b;
    if (data[p + 3] === 0) max = 0;
    level[i] = max;
    const isBlack = max <= NO_DATA_MAX ? 1 : 0;
    black[i] = isBlack;
    blackCount += isBlack;
  }
  if (blackCount === 0) return 'none';
  if (blackCount === n) return 'all';

  // Les llavors: el negre pur amb tots els veïns negres. Fora de la tessel·la compta com a negre, perquè el negre que
  // arriba a la vora no hi deixi una línia a la junta amb la tessel·la del costat.
  erode3(black, width, height, region, tmp);
  if (!region.includes(1)) return 'none';

  // La taca: tot el gairebé negre connectat a les llavors (també en diagonal). Només cal partir de les llavors de la
  // vora: les de dins ja estan envoltades de llavors (així una tessel·la gairebé negra no recorre cada píxel 8 cops).
  erode3(region, width, height, inner, tmp);
  let top = 0;
  for (let i = 0; i < n; i++) if (region[i] && !inner[i]) stack[top++] = i;
  while (top > 0) {
    const i = stack[--top];
    const x = i % width;
    const y = (i - x) / width;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
        const j = yy * width + xx;
        if (!region[j] && level[j] <= NOISE_MAX) {
          region[j] = 1;
          stack[top++] = j;
        }
      }
    }
  }

  // Transparent la taca, i la vora de EDGE_PX px s'esvaeix segons com n'és de fosca (`inner` ja no cal: hi va la vora).
  const zone = inner;
  dilate(region, width, height, EDGE_PX, zone, tmp);
  for (let i = 0, p = 3; i < n; i++, p += 4) {
    if (!zone[i] || level[i] >= EDGE_OPAQUE) continue;
    const alpha = region[i] ? 0 : Math.max(0, Math.round((255 * (level[i] - NOISE_MAX)) / (EDGE_OPAQUE - NOISE_MAX)));
    if (alpha < data[p]) data[p] = alpha;
  }
  return 'some';
}
