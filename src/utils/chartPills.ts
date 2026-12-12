// src/utils/chartPills.ts
// On van les píndoles «Màxima» i «Mínima» del gràfic de temperatura de les 24 hores (SmartForecastCharts). Cada píndola
// prova uns quants llocs al voltant del seu punt i es queda el més proper que no tapa res: ni l'altra píndola, ni el nom
// del dia de la mitjanit, ni el claudàtor del desacord i la seva xifra, ni la corba. Abans la mínima, quan no cabia a
// sota, pujava fins a dalt de tot i hi trepitjava la màxima (Barcelona, 12/12/2026: «Màxima» quedava sota «Mínima 12°
// · 01H» a 320, 375 i 412 px) o el nom del dia; i la màxima tapava el nom del dia quan no era a dalt de l'eix (Denver).

export interface Rect { l: number; t: number; r: number; b: number }
export interface PillSize { w: number; h: number }
export interface ChartPoint { x: number; y: number }
/** `left` és el centre (les píndoles es pinten amb -translate-x-1/2) i `top`, la vora de dalt. */
export interface PillSpot {
    left: number;
    top: number;
    /** Línia guia del punt a la píndola, quan queda apartada (ja escurçada pels dos cantons). */
    guide: { x1: number; y1: number; x2: number; y2: number } | null;
}

export interface PlacePillsInput {
    /** Vora dreta de la zona del gràfic: més enllà hi ha l'escala de l'eix Y. */
    plotRight: number;
    /** Línia de base (el zero de l'eix): cap píndola no hi baixa. */
    baselineY: number;
    /** La corba que es dibuixa (només els punts amb dada). */
    curve: ReadonlyArray<ChartPoint>;
    high: (ChartPoint & { size: PillSize }) | null;
    low: (ChartPoint & { size: PillSize }) | null;
    /** El que no es pot tapar: el nom del dia de cada mitjanit, el claudàtor del desacord i la seva xifra. */
    obstacles: ReadonlyArray<Rect>;
}

export interface PillLayout {
    high: PillSpot | null;
    low: PillSpot | null;
}

// Distància entre la píndola i el seu punt (el punt fa 3,5 px de radi).
const GAP_ABOVE = 6;
const GAP_BELOW = 9;
// Marge al voltant de la corba i dels obstacles: tocar-los de cantó també es veu enganxat.
const CLEARANCE = 2;
// La píndola pot passar uns píxels del marge dret: l'escala de l'eix comença una mica més enllà (xifres alineades a la dreta).
const AXIS_OVERHANG = 10;
// Desplaçaments horitzontals que es proven, en quarts de l'amplada de la píndola (fins a una amplada i mitja).
const SHIFT_QUARTERS = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6];
// La mínima, a igual distància, millor a sota del punt que a sobre.
const ABOVE_PENALTY = 8;
// A partir d'aquesta distància del punt, la píndola porta una línia guia.
const GUIDE_MIN_DISTANCE = 10;
// Apartar-se de costat pesa més que amunt o avall: a la mateixa columna que el punt (la mateixa hora), la píndola es llegeix
// com seva; de costat, sovint queda a l'altra banda d'una altra marca (Madrid a 320 px: la mínima saltava el claudàtor).
const SIDEWAYS_WEIGHT = 1.5;
// La línia guia que hauria de travessar una altra marca (el claudàtor, la seva xifra, el nom del dia o l'altra píndola)
// fa que la píndola es llegeixi com d'aquella marca: aquell lloc compta com si fos força més lluny.
const GUIDE_CROSSING_PENALTY = 40;

const rectOf = (left: number, top: number, size: PillSize): Rect => ({
    l: left - size.w / 2,
    r: left + size.w / 2,
    t: top,
    b: top + size.h
});

const overlaps = (a: Rect, b: Rect, pad = 0): boolean =>
    a.l < b.r + pad && b.l < a.r + pad && a.t < b.b + pad && b.t < a.b + pad;

/** El punt del rectangle més proper a (x, y). */
const nearestOnRect = (rect: Rect, x: number, y: number): ChartPoint => ({
    x: Math.max(rect.l, Math.min(rect.r, x)),
    y: Math.max(rect.t, Math.min(rect.b, y))
});

/** Distància del punt a la píndola, amb l'apartament de costat més car (SIDEWAYS_WEIGHT). */
const placementCost = (rect: Rect, p: ChartPoint): number => {
    const q = nearestOnRect(rect, p.x, p.y);
    return Math.hypot((q.x - p.x) * SIDEWAYS_WEIGHT, q.y - p.y);
};

/** La corba passa per dins del rectangle (també entre dos punts: es mira el tram sencer). */
const coversCurve = (rect: Rect, curve: ReadonlyArray<ChartPoint>): boolean => {
    const box = { l: rect.l - CLEARANCE, r: rect.r + CLEARANCE, t: rect.t - CLEARANCE, b: rect.b + CLEARANCE };
    for (let i = 0; i < curve.length; i++) {
        const p = curve[i];
        if (p.x >= box.l && p.x <= box.r && p.y >= box.t && p.y <= box.b) return true;
        const q = curve[i + 1];
        if (!q || q.x === p.x) continue;
        // Tram entre p i q: el tros que cau dins de l'amplada del rectangle, amb la y interpolada als dos extrems.
        const x0 = Math.max(Math.min(p.x, q.x), box.l);
        const x1 = Math.min(Math.max(p.x, q.x), box.r);
        if (x0 > x1) continue;
        const yAt = (x: number) => p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
        const ya = yAt(x0);
        const yb = yAt(x1);
        if (Math.max(ya, yb) >= box.t && Math.min(ya, yb) <= box.b) return true;
    }
    return false;
};

/** Centres possibles: sobre el punt i, si no hi cap, cap a un costat o l'altre, sense sortir del gràfic. */
const centersFor = (x: number, w: number, plotRight: number): number[] => {
    const half = w / 2;
    const clampX = (v: number) => Math.max(half, Math.min(plotRight + AXIS_OVERHANG - half, v));
    const out: number[] = [];
    for (const q of SHIFT_QUARTERS) {
        const v = clampX(x + (q * w) / 4);
        if (!out.some(o => Math.abs(o - v) < 1)) out.push(v);
    }
    return out;
};

/**
 * El punt més alt de la corba dins d'una franja horitzontal, amb el marge de CLEARANCE (per posar-hi una píndola per
 * sobre). També entre dos punts: si la corba puja just a la vora de la franja, compta on arriba (com a coversCurve).
 */
const curveTopBetween = (curve: ReadonlyArray<ChartPoint>, l: number, r: number, fallback: number): number => {
    const lo = l - CLEARANCE;
    const hi = r + CLEARANCE;
    let top = fallback;
    for (let i = 0; i < curve.length; i++) {
        const p = curve[i];
        if (p.x >= lo && p.x <= hi) top = Math.min(top, p.y);
        const q = curve[i + 1];
        if (!q || q.x === p.x) continue;
        const x0 = Math.max(Math.min(p.x, q.x), lo);
        const x1 = Math.min(Math.max(p.x, q.x), hi);
        if (x0 > x1) continue;
        const yAt = (x: number) => p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
        top = Math.min(top, yAt(x0), yAt(x1));
    }
    return top;
};

/** El segment de (x1, y1) a (x2, y2) passa per dins d'algun dels rectangles (es mostreja cada 2 px). */
const segmentCrosses = (x1: number, y1: number, x2: number, y2: number, rects: ReadonlyArray<Rect>): boolean => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 2));
    for (let i = 1; i < steps; i++) {
        const x = x1 + ((x2 - x1) * i) / steps;
        const y = y1 + ((y2 - y1) * i) / steps;
        if (rects.some(r => x > r.l && x < r.r && y > r.t && y < r.b)) return true;
    }
    return false;
};

interface Candidate { left: number; top: number; penalty: number }

const choose = (
    point: ChartPoint,
    size: PillSize,
    candidates: Candidate[],
    blocked: ReadonlyArray<Rect>,
    curve: ReadonlyArray<ChartPoint>
): Candidate | null => {
    const scored = candidates
        .filter(c => c.top >= 0)
        .map(c => {
            const rect = rectOf(c.left, c.top, size);
            const near = nearestOnRect(rect, point.x, point.y);
            const guided = Math.hypot(near.x - point.x, near.y - point.y) >= GUIDE_MIN_DISTANCE;
            const crossing = guided && segmentCrosses(point.x, point.y, near.x, near.y, blocked) ? GUIDE_CROSSING_PENALTY : 0;
            return { c, rect, cost: placementCost(rect, point) + c.penalty + crossing };
        })
        .filter(({ rect }) => !blocked.some(o => overlaps(rect, o, CLEARANCE)))
        .sort((a, b) => a.cost - b.cost);
    // El més proper que no tapa res; si no n'hi ha cap, el més proper que almenys no tapa text (la corba es veu pels costats).
    return (scored.find(({ rect }) => !coversCurve(rect, curve)) ?? scored[0])?.c ?? null;
};

const spotOf = (c: Candidate, point: ChartPoint, size: PillSize): PillSpot => {
    const rect = rectOf(c.left, c.top, size);
    const near = nearestOnRect(rect, point.x, point.y);
    const d = Math.hypot(near.x - point.x, near.y - point.y);
    if (d < GUIDE_MIN_DISTANCE) return { left: c.left, top: c.top, guide: null };
    // Del cantó de la píndola fins a 6 px del punt.
    const k = (d - 6) / d;
    return {
        left: c.left,
        top: c.top,
        guide: { x1: near.x, y1: near.y, x2: near.x + (point.x - near.x) * k, y2: near.y + (point.y - near.y) * k }
    };
};

export const placeChartPills = ({ plotRight, baselineY, curve, high, low, obstacles }: PlacePillsInput): PillLayout => {
    let highSpot: PillSpot | null = null;
    let highRect: Rect | null = null;
    if (high) {
        const { w, h } = high.size;
        const centers = centersFor(high.x, w, plotRight);
        const nearTop = Math.max(0, high.y - GAP_ABOVE - h);
        // Just a sobre del punt; si allà hi ha el nom del dia, a la fila de dalt de tot (el gràfic hi deixa lloc).
        const candidates: Candidate[] = [
            ...centers.map(left => ({ left, top: nearTop, penalty: 0 })),
            ...centers.map(left => ({ left, top: 0, penalty: 0 }))
        ];
        const chosen = choose(high, high.size, candidates, obstacles, curve) ?? candidates[0];
        highSpot = spotOf(chosen, high, high.size);
        highRect = rectOf(chosen.left, chosen.top, high.size);
    }

    let lowSpot: PillSpot | null = null;
    if (low) {
        const { w, h } = low.size;
        const centers = centersFor(low.x, w, plotRight);
        const blocked = highRect ? [...obstacles, highRect] : obstacles;
        const belowTop = low.y + GAP_BELOW;
        const nearTop = low.y - GAP_ABOVE - h;
        // A sota (on sol haver-hi lloc: és el punt més baix); just a sobre; i per sobre de la corba d'aquella franja.
        const candidates: Candidate[] = [];
        if (belowTop + h <= baselineY) candidates.push(...centers.map(left => ({ left, top: belowTop, penalty: 0 })));
        candidates.push(...centers.map(left => ({ left, top: nearTop, penalty: ABOVE_PENALTY })));
        candidates.push(...centers.map(left => ({
            left,
            top: Math.min(nearTop, curveTopBetween(curve, left - w / 2, left + w / 2, low.y) - GAP_ABOVE - h),
            penalty: ABOVE_PENALTY
        })));
        // Sense cap lloc lliure, com abans: per sobre de la corba, sobre el punt.
        const fallback = { left: centers[0], top: Math.max(0, Math.min(nearTop, curveTopBetween(curve, centers[0] - w / 2, centers[0] + w / 2, low.y) - GAP_ABOVE - h)), penalty: 0 };
        const chosen = choose(low, low.size, candidates, blocked, curve) ?? fallback;
        lowSpot = spotOf(chosen, low, low.size);
    }

    return { high: highSpot, low: lowSpot };
};

/** Mida aproximada d'una píndola abans de poder-la mesurar (11 px, px-2, py-0.5 i vora d'1 px). */
export const estimatePillSize = (text: string): PillSize => ({ w: Math.round(text.length * 6.3 + 18), h: 22 });

/** Rectangle aproximat d'un text SVG en lletra monoespaiada (font-mono) de `fontSize` px, amb la base a `y`. */
export const monoTextRect = (x: number, y: number, text: string, fontSize: number): Rect => ({
    l: x,
    r: x + text.length * fontSize * 0.6,
    t: y - fontSize * 0.8,
    b: y + fontSize * 0.25
});
