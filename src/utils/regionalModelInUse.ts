// src/utils/regionalModelInUse.ts
// El model d'alta resolució que fa servir DE DEBÒ la previsió d'ara. El que toca a la ubicació (selectRegionalModel, per
// rectangle) no sempre hi arriba a posar dades: el domini real no és un rectangle, o la petició ha fallat. Llavors la
// capçalera de la targeta d'Ara diu "Model global · Aquí no arriba cap model d'alta resolució" (mira current.source) i,
// abans, el botó "AROME HD" hi era igualment. Els accessos a la previsió hora a hora d'aquest model (el botó de la
// targeta i l'enllaç del peu d'«Evolució horària») només hi són si el model és el de current.source.
import type { RegionalModel } from '../constants/regionalModels';

export const regionalModelInUse = (
    model: RegionalModel | null | undefined,
    source: unknown
): RegionalModel | null =>
    model && typeof source === 'string' && source === model.label ? model : null;
