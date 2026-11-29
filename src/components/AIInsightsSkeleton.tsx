// src/components/AIInsightsSkeleton.tsx
// L'esquelet de l'anàlisi de la IA, amb la forma de la targeta (capçalera, text i consells). Surt mentre la IA respon
// (vegeu useWeatherAI: el resum local ja no es pinta abans que la IA) i mentre es descarrega el codi de la targeta, així
// no hi ha dos esquelets diferents l'un rere l'altre. Fora del mòdul d'AIInsights perquè el pugui fer servir el Suspense.
import { Sparkles } from 'lucide-react';
import { TRANSLATIONS, type Language } from '../translations';

export function AIInsightsSkeleton({ lang }: { lang: Language }) {
    const t = TRANSLATIONS[lang] || TRANSLATIONS.ca;
    return (
        <div
            role="status"
            aria-busy="true"
            data-testid="ai-insights-skeleton"
            className="flex flex-col w-full h-full min-h-[200px] sm:min-h-[220px] rounded-2xl sm:rounded-3xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] relative overflow-hidden ring-1 ring-inset bg-slate-950/80 ring-white/10"
        >
            <span className="sr-only">{t.aiAnalysisLoading}</span>

            {/* La capçalera de sempre (el títol ja hi és) i, a la dreta, el lloc de les insígnies */}
            <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-2.5 p-4 sm:p-5 md:p-6 pb-2.5 sm:pb-3 shrink-0 border-b border-white/5">
                <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest text-slate-500 min-w-0">
                    <Sparkles className="w-4 h-4 text-cyan-400/60 shrink-0" />
                    <span className="truncate">{t.aiAnalysis} | +6H</span>
                </div>
                <div className="h-7 w-32 rounded-full bg-slate-800/70 animate-pulse" />
            </div>

            {/* El text (tres línies, com un resum de la IA) i els dos consells */}
            <div aria-hidden="true" className="flex-1 p-4 sm:p-5 md:p-6 pt-3.5 sm:pt-4 flex flex-col justify-between gap-5 animate-pulse">
                <div className="space-y-3 py-1">
                    <div className="h-4 sm:h-5 w-full bg-slate-800/60 rounded" />
                    <div className="h-4 sm:h-5 w-11/12 bg-slate-800/60 rounded" />
                    <div className="h-4 sm:h-5 w-3/5 bg-slate-800/60 rounded" />
                </div>
                <div className="pt-4 border-t border-white/5 flex flex-col sm:flex-row gap-2.5">
                    <div className="h-9 w-full sm:w-48 bg-slate-800/50 rounded-xl" />
                    <div className="h-9 w-full sm:w-40 bg-slate-800/50 rounded-xl" />
                </div>
            </div>
        </div>
    );
}
