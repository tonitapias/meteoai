// src/components/widgets/ConsensusInactiveWidget.tsx
import React from 'react';
import { Language } from '../../translations';
import { Cpu, AlertTriangle } from 'lucide-react';
import { MATRIX_BG } from './widgetStyles';

interface ConsensusInactiveWidgetProps {
  lang?: Language | string;
  // 'no-coverage': cap model regional cobreix la ubicació (la previsió ja surt dels models globals).
  // 'unavailable': n'hi ha un, però a l'hora d'ara la previsió no en porta dades (la petició del model regional ha fallat)
  // o no han arribat els models globals: no hi ha res a comparar.
  reason?: 'no-coverage' | 'unavailable';
}

// Fins al 03/12/2026, 'unavailable' volia dir que la petició a part del best_match havia fallat; ara la comparació surt de
// la mateixa previsió (vegeu ConsensusSection) i només falla si no hi ha dades del model regional o dels globals.
const translations = {
  ca: {
    title: "Què hi veu l'alta resolució",
    badge: { 'no-coverage': 'Cobertura Global', unavailable: 'Comparació No Disponible' },
    description: {
      'no-coverage': "Aquí no arriba cap model d'alta resolució: la previsió ja surt dels models globals i no hi ha cap model regional per comparar-hi. L'acord entre els models globals és als gràfics de dalt.",
      unavailable: "Ara mateix la previsió no porta les dades del model d'alta resolució o dels models globals, i no hi ha res a comparar. Quan s'actualitzi la previsió, tornarà a sortir."
    },
    action: { 'no-coverage': 'Mode global en ús', unavailable: 'Sense comparació' }
  },
  es: {
    title: 'Qué ve la alta resolución',
    badge: { 'no-coverage': 'Cobertura Global', unavailable: 'Comparación No Disponible' },
    description: {
      'no-coverage': "Aquí no llega ningún modelo de alta resolución: la previsión ya sale de los modelos globales y no hay ningún modelo regional con el que compararla. El acuerdo entre los modelos globales está en los gráficos de arriba.",
      unavailable: "Ahora mismo la previsión no trae los datos del modelo de alta resolución o de los modelos globales, y no hay nada que comparar. Cuando se actualice la previsión, volverá a salir."
    },
    action: { 'no-coverage': 'Modo global en uso', unavailable: 'Sin comparación' }
  },
  en: {
    title: 'What high resolution sees',
    badge: { 'no-coverage': 'Global Coverage', unavailable: 'Comparison Unavailable' },
    description: {
      'no-coverage': "No high-resolution model covers this place: the forecast already comes from the global models, so there is no regional model to compare. The agreement between the global models is shown in the charts above.",
      unavailable: "Right now the forecast lacks the high-resolution or the global model data, so there is nothing to compare. It will come back when the forecast updates."
    },
    action: { 'no-coverage': 'Global mode in use', unavailable: 'No comparison' }
  },
  fr: {
    title: 'Ce que voit la haute résolution',
    badge: { 'no-coverage': 'Couverture Globale', unavailable: 'Comparaison Indisponible' },
    description: {
      'no-coverage': "Aucun modèle haute résolution ne couvre ce lieu : la prévision vient déjà des modèles globaux et il n'y a pas de modèle régional à comparer. L'accord entre les modèles globaux est dans les graphiques ci-dessus.",
      unavailable: "Pour le moment, la prévision n'a pas les données du modèle haute résolution ou des modèles globaux : rien à comparer. Cela reviendra à la prochaine mise à jour de la prévision."
    },
    action: { 'no-coverage': 'Mode global en cours', unavailable: 'Aucune comparaison' }
  }
};

export const ConsensusInactiveWidget: React.FC<ConsensusInactiveWidgetProps> = ({
    lang = 'ca',
    reason = 'no-coverage'
}) => {
  const safeLang = lang in translations ? (lang as keyof typeof translations) : 'en';
  const langT = translations[safeLang];
  const t = {
    title: langT.title,
    badge: langT.badge[reason],
    description: langT.description[reason],
    action: langT.action[reason]
  };

  // Mateix marc que la targeta activa (vores fines, sense animacions infinites ni resplendor): és un avís tranquil.
  return (
    <section className="relative w-full overflow-hidden rounded-[2rem] border border-white/[0.07] bg-gradient-to-b from-[#0e1018] to-[#0a0b11]">
      <div className={MATRIX_BG}></div>
      <div className="relative z-10 px-4 sm:px-5 md:px-6 py-4 md:py-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className="text-base font-semibold text-slate-100">{t.title}</h2>
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            {t.badge}
          </span>
        </div>
        <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-slate-400">{t.description}</p>
        <div className="mt-3 flex items-center gap-2 border-t border-white/[0.06] pt-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[#7a879b]">
          <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t.action}</span>
        </div>
      </div>
    </section>
  );
};
