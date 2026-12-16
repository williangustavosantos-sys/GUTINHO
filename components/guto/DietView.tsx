'use client';

import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Apple,
  ArrowLeftRight,
  ChevronRight,
  Droplet,
  Dumbbell,
  Flame,
  HelpCircle,
  Info,
  Plus,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  calculateNutritionSummary,
  evaluateDietPlanSafetyStatus,
  generateDeterministicId,
  getActiveMemories,
} from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import {
  collectAllConfirmedFoodExclusions,
  getActiveOperationalFacts,
} from '@/lib/guto-memory';
import { validateDietPlanAgainstRestrictions } from '@/lib/guto-highs-nutrition';
import {
  DEMONSTRATIVE_NUTRITION_TABLE,
  calculateFoodSubstitution,
} from '@/lib/guto-nutrition-kb';
import {
  quickLogInitialMacroFields,
  suggestQuickLogMacros,
} from '@/lib/guto-diet-quick-log';
import type { GutoState, MealCategory, MealEntry } from '@/lib/guto-types';

interface DietViewProps {
  state: GutoState;
  onAddMeal: (meal: MealEntry) => void;
  onDeleteMeal: (mealId: string) => void;
  onAddWater: (amountMl: number) => void;
  onAskGuto?: (prompt: string) => void;
}

function renderSlotIcon(category: MealCategory) {
  switch (category) {
    case 'cafe':
      return <Sunrise className="w-4 h-4 text-cyan-500" />;
    case 'almoco':
      return <Sun className="w-4 h-4 text-cyan-500" />;
    case 'lanche':
      return <Apple className="w-4 h-4 text-cyan-500" />;
    case 'jantar':
      return <Sunset className="w-4 h-4 text-cyan-500" />;
    default:
      return <UtensilsCrossed className="w-4 h-4 text-cyan-500" />;
  }
}

function formatShortFoodLabel(rawName: string): string {
  const cleaned = rawName
    .replace(
      /\b(cozido no vapor|cozido|cozida|grelhado|grelhada|assado|assada|naturais|natural|naturale|fresca|fresco|extravirgem|extravergine di oliva|alla griglia|al vapore|cotti|cotte|bollite|bollito|steamed|grilled|cooked|roasted|raw|extra-virgin)\b/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const words = (cleaned || rawName).split(' ').filter(Boolean);
  if (words.length <= 2) return words.join(' ');
  // Keep 3 words when the second word is a short preposition ("Peito de frango", "Petto di pollo", "Fiocchi di avena")
  if (words[1].length <= 2) return words.slice(0, 3).join(' ');
  return words.slice(0, 2).join(' ');
}

function buildSlotPreviewSummary(items: ReadonlyArray<{ name: string }>): string {
  const uniqueLabels: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const label = formatShortFoodLabel(item.name);
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueLabels.push(label);
    }
    if (uniqueLabels.length >= 3) break;
  }
  return uniqueLabels.join(' · ');
}

export default function DietView({
  state,
  onAddMeal,
  onDeleteMeal,
  onAddWater,
  onAskGuto,
}: DietViewProps) {
  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const summary = calculateNutritionSummary(state);
  const todayMeals = state.meals.filter((m) => m.date === state.activeDate);
  const pendingFoodRestrictions = (state.foodRestrictions ?? []).filter(
    (r) => r.status === 'pending_clarification',
  );
  const dietSafety = evaluateDietPlanSafetyStatus(state);
  const activeFoodExclusions = collectAllConfirmedFoodExclusions(state);
  const dietModalityLabel =
    state.dietPlan.modality === 'professional'
      ? lang === 'it-IT'
        ? 'Professionale'
        : lang === 'en-US'
          ? 'Professional'
          : 'Profissional'
      : state.dietPlan.modality === 'collaboration'
        ? lang === 'it-IT'
          ? 'Collaborazione'
          : lang === 'en-US'
            ? 'Collaboration'
            : 'Colaboração'
        : 'GUTO';

  const askGutoAboutMeal = (slotLabel: string, foodsSummary: string) => {
    if (!onAskGuto) return;
    const prompt =
      lang === 'it-IT'
        ? `Ho un dubbio sul pasto "${slotLabel}" (${foodsSummary}). Posso fare una sostituzione equivalente o aggiustarlo oggi?`
        : lang === 'en-US'
          ? `I have a question about "${slotLabel}" (${foodsSummary}). Can we swap or adjust it for today?`
          : `Tenho uma dúvida sobre a refeição "${slotLabel}" (${foodsSummary}). Posso fazer uma troca equivalente ou ajustar hoje?`;
    onAskGuto(prompt);
  };

  const legacyDietNotes = getActiveMemories(state)
    .filter((m) => m.category === 'restricao' || m.category === 'objetivo' || m.category === 'preferencia')
    .map((m) => ({ id: m.id, badge: m.category, content: m.content }));

  const factDietNotes = getActiveOperationalFacts(state.operationalFacts, state.activeDate)
    .filter(
      (f) =>
        f.factType === 'FOOD_CONSTRAINT' ||
        f.factType === 'FOOD_EXCLUSION' ||
        f.factType === 'GOAL',
    )
    .map((f) => ({
      id: `fact-${f.id}`,
      badge:
        f.factType === 'FOOD_EXCLUSION'
          ? 'exclusao'
          : f.factType === 'FOOD_CONSTRAINT'
            ? 'restricao'
            : 'objetivo',
      content: f.summary || f.canonicalKey,
    }));

  const dietNotes = [...factDietNotes, ...legacyDietNotes];

  const [dietSubTab, setDietSubTab] = useState<'plano' | 'troca' | 'registro'>('plano');
  const [selectedSlotCategory, setSelectedSlotCategory] = useState<MealCategory | null>(null);
  const [notesSheetOpen, setNotesSheetOpen] = useState(false);
  const [showSuspendedArchive, setShowSuspendedArchive] = useState(false);

  // Temporary substitution calculator (never mutates official plan)
  const [origFood, setOrigFood] = useState('arroz_cozido');
  const [origGrams, setOrigGrams] = useState('150');
  const [subFood, setSubFood] = useState('polenta_cozida');

  const [name, setName] = useState('');
  const [category, setCategory] = useState<MealCategory>('almoco');
  // Quick-log macros start EMPTY (never example values): the only values
  // that may appear here come from the catalog suggestion below or from
  // the user typing them.
  const quickLogInitialFields = quickLogInitialMacroFields();
  const [calories, setCalories] = useState(quickLogInitialFields.calories);
  const [protein, setProtein] = useState(quickLogInitialFields.protein);
  const [carbs, setCarbs] = useState(quickLogInitialFields.carbs);
  const [fat, setFat] = useState(quickLogInitialFields.fat);
  // Once the user edits any macro by hand, catalog suggestions stop
  // overwriting their numbers for this entry.
  const macrosManuallyEditedRef = useRef(false);

  const applyQuickLogSuggestion = (nextName: string) => {
    if (macrosManuallyEditedRef.current) return;
    const suggestion = suggestQuickLogMacros(nextName);
    if (suggestion) {
      setCalories(suggestion.fields.calories);
      setProtein(suggestion.fields.protein);
      setCarbs(suggestion.fields.carbs);
      setFat(suggestion.fields.fat);
    } else {
      // No catalog match: clear any stale suggestion so a previous
      // food's macros are never recorded for a different food.
      const emptyFields = quickLogInitialMacroFields();
      setCalories(emptyFields.calories);
      setProtein(emptyFields.protein);
      setCarbs(emptyFields.carbs);
      setFat(emptyFields.fat);
    }
  };

  const handleQuickLogNameChange = (nextName: string) => {
    setName(nextName);
    applyQuickLogSuggestion(nextName);
  };

  const markMacrosManuallyEdited = () => {
    macrosManuallyEditedRef.current = true;
  };
  const [time, setTime] = useState('13:00');

  // Never open an active recommendation detail sheet while the diet prescription is suspended for safety
  const selectedSlot = !dietSafety.suspended
    ? state.dietPlan.slots.find((s) => s.category === selectedSlotCategory) ?? null
    : null;

  const subPreview = calculateFoodSubstitution({
    originalFoodQuery: origFood,
    originalGrams: Math.max(10, Number(origGrams) || 150),
    substituteFoodQuery: subFood,
    lactoseRestricted:
      activeFoodExclusions.some((tok) => tok.includes('lactose') || tok.includes('milk_protein')) ||
      dietNotes.some((m) => m.content.toLowerCase().includes('lactose') || m.content.toLowerCase().includes('lattosio')),
  });

  const substituteSafetyCheck =
    subPreview.ok && subPreview.substitute && activeFoodExclusions.length > 0
      ? validateDietPlanAgainstRestrictions(
          [
            {
              category: 'almoco',
              label: 'Substituição',
              targetTime: '12:00',
              items: [
                {
                  id: 'sub-preview',
                  foodKey: subFood,
                  name: subPreview.substitute.name,
                  grams: subPreview.substitute.grams,
                  calories: subPreview.substitute.calories,
                  proteinGrams: subPreview.substitute.proteinGrams,
                  carbsGrams: subPreview.substitute.carbsGrams,
                  fatGrams: subPreview.substitute.fatGrams,
                },
              ],
            },
          ],
          activeFoodExclusions,
        )
      : { valid: true, violations: [] };

  const handleSubmitMeal = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    onAddMeal({
      id: generateDeterministicId('meal'),
      date: state.activeDate,
      time: /^\d{2}:\d{2}$/.test(time) ? time : '13:00',
      name: cleanName,
      category,
      calories: Math.max(0, Math.round(Number(calories) || 0)),
      proteinGrams: Math.max(0, Math.round(Number(protein) || 0)),
      carbsGrams: Math.max(0, Math.round(Number(carbs) || 0)),
      fatGrams: Math.max(0, Math.round(Number(fat) || 0)),
      source: 'manual',
    });

    setName('');
    // Reset name AND all macros: nothing is inherited by the next log.
    const resetFields = quickLogInitialMacroFields();
    setCalories(resetFields.calories);
    setProtein(resetFields.protein);
    setCarbs(resetFields.carbs);
    setFat(resetFields.fat);
    macrosManuallyEditedRef.current = false;
    setDietSubTab('plano');
    setSelectedSlotCategory(category);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden relative">
      {/* Compact Hero Macro & Water Card */}
      <div className="shrink-0 guto-card rounded-[20px] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Flame className="w-5 h-5 text-cyan-500 shrink-0" />
            <div className="flex items-baseline gap-1 min-w-0">
              <span className="font-display font-extrabold text-xl tracking-tight text-[#0D2235] dark:text-white tabular-nums">
                {state.settings.dailyCalories.toLocaleString(lang)}
              </span>
              <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                {lang === 'it-IT' ? 'kcal/giorno' : lang === 'en-US' ? 'kcal/day' : 'kcal/dia'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-extrabold uppercase tracking-[0.08em] bg-white/90 text-[#0D2235] border border-cyan-200/80 dark:bg-slate-800 dark:text-cyan-200 dark:border-cyan-500/30">
              {dietModalityLabel}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[9.5px] font-extrabold uppercase tracking-[0.08em] bg-cyan-50 text-cyan-700 border border-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-200 dark:border-cyan-500/30">
              <Dumbbell className="w-3 h-3" />
              {p2.objectiveLabels[state.settings.objective].toUpperCase()}
            </span>
            <button
              type="button"
              onClick={() => setNotesSheetOpen(true)}
              aria-label={p2.dietObservationsTitle}
              title={p2.dietObservationsTitle}
              className="guto-orb-btn w-7 h-7 rounded-full flex items-center justify-center text-cyan-600 dark:text-cyan-400 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {pendingFoodRestrictions.length > 0 && (
          <div className="rounded-xl bg-amber-50/95 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-500/35 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
              <span className="truncate font-semibold">
                {lang === 'en-US'
                  ? `Clarify restriction: ${pendingFoodRestrictions.map((r) => r.rawText).join(', ')}`
                  : `Esclarecer restrição: ${pendingFoodRestrictions.map((r) => r.rawText).join(', ')}`}
              </span>
            </div>
            {onAskGuto && (
              <button
                type="button"
                onClick={() =>
                  onAskGuto(
                    `Quero esclarecer o item "${pendingFoodRestrictions[0].rawText}" da minha lista de restrições alimentares.`,
                  )
                }
                className="shrink-0 rounded-full bg-amber-500 text-white px-2.5 py-0.5 text-[9.5px] font-extrabold cursor-pointer"
              >
                Esclarecer
              </button>
            )}
          </div>
        )}

        {/* 3 Compact Macro Columns */}
        <div className="grid grid-cols-3 divide-x divide-slate-200/80 dark:divide-slate-700/80">
          <div className="text-center px-1">
            <p className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-white tabular-nums">
              {summary.proteinGrams}/{state.settings.proteinGrams}g
            </p>
            <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-400">
              {p2.dietProteinLabel.toUpperCase()}
            </p>
          </div>
          <div className="text-center px-1">
            <p className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-white tabular-nums">
              {summary.carbsGrams}/{state.settings.carbsGrams}g
            </p>
            <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              {p2.dietCarbsLabel.toUpperCase()}
            </p>
          </div>
          <div className="text-center px-1">
            <p className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-white tabular-nums">
              {summary.fatGrams}/{state.settings.fatGrams}g
            </p>
            <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              {p2.dietFatLabel.toUpperCase()}
            </p>
          </div>
        </div>

        {/* Calorie Progress + Hydration Row */}
        <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
            <span>
              {lang === 'it-IT' ? 'Oggi' : lang === 'en-US' ? 'Today' : 'Hoje'}: {summary.calories} kcal
            </span>
            <span>
              {summary.remainingCalories >= 0
                ? lang === 'it-IT'
                  ? `Restano ${summary.remainingCalories} kcal`
                  : lang === 'en-US'
                    ? `${summary.remainingCalories} kcal left`
                    : `Restam ${summary.remainingCalories} kcal`
                : `+${Math.abs(summary.remainingCalories)} kcal`}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full guto-xp-track overflow-hidden">
            <div
              className="h-full rounded-full guto-xp-fill transition-all duration-300"
              style={{ width: `${Math.min(100, summary.caloriePct)}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              <Droplet className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
              <span className="text-[11px] font-bold text-[#0D2235] dark:text-white font-mono tabular-nums">
                {(summary.waterMl / 1000).toFixed(2)}L / {(state.settings.waterMl / 1000).toFixed(1)}L
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onAddWater(250)}
                className="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold bg-cyan-50 text-cyan-800 border border-cyan-200/80 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-200 cursor-pointer"
              >
                +250ml
              </button>
              <button
                type="button"
                onClick={() => onAddWater(500)}
                className="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold bg-cyan-50 text-cyan-800 border border-cyan-200/80 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-200 cursor-pointer"
              >
                +500ml
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Crisp 3-Tab Switcher */}
      <div className="shrink-0 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setDietSubTab('plano')}
          className={`rounded-full py-2 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-extrabold transition-all cursor-pointer ${
            dietSubTab === 'plano'
              ? 'guto-cyan-cta'
              : 'guto-card text-[#0D2235] dark:text-slate-200'
          }`}
        >
          <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'it-IT' ? 'Piano' : lang === 'en-US' ? 'Plan' : 'Plano'}</span>
        </button>

        <button
          type="button"
          onClick={() => setDietSubTab('troca')}
          className={`rounded-full py-2 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-extrabold transition-all cursor-pointer ${
            dietSubTab === 'troca'
              ? 'guto-cyan-cta'
              : 'guto-card text-[#0D2235] dark:text-slate-200'
          }`}
        >
          <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'it-IT' ? 'Cambia' : lang === 'en-US' ? 'Swap' : 'Trocar'}</span>
        </button>

        <button
          type="button"
          onClick={() => setDietSubTab('registro')}
          className={`rounded-full py-2 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-extrabold transition-all cursor-pointer ${
            dietSubTab === 'registro'
              ? 'guto-cyan-cta'
              : 'guto-card text-[#0D2235] dark:text-slate-200'
          }`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'it-IT' ? 'Registra' : lang === 'en-US' ? 'Log' : 'Registrar'}</span>
        </button>
      </div>

      {/* Tab 1: Prescribed Meal Slots (respects official safetyBlocked / pending food safety state) */}
      {dietSubTab === 'plano' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-0.5">
          {dietSafety.suspended ? (
            <div
              data-testid="diet-safety-suspended-banner"
              className="guto-card rounded-[18px] p-3.5 border border-rose-300/90 dark:border-rose-500/40 bg-rose-50/85 dark:bg-rose-950/35 space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-full bg-rose-100 dark:bg-rose-500/20 flex items-center justify-center shrink-0 text-rose-600 dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="font-display text-xs font-extrabold uppercase tracking-[0.08em] text-rose-800 dark:text-rose-200">
                    {lang === 'en-US'
                      ? 'Diet recommendation paused for safety'
                      : lang === 'it-IT'
                        ? 'Piano alimentare sospeso per sicurezza'
                        : 'Recomendação alimentar suspensa por segurança'}
                  </p>
                  <p className="text-[11.5px] leading-relaxed text-rose-950/90 dark:text-rose-100/90">
                    {dietSafety.reason}
                  </p>
                  <p className="text-[10.5px] text-slate-600 dark:text-slate-300">
                    {lang === 'en-US'
                      ? `Original prescription preserved (${dietSafety.sourceLabel} · ${dietModalityLabel}). Real intake logging and hydration remain available.`
                      : lang === 'it-IT'
                        ? `Prescrizione originale preservata (${dietSafety.sourceLabel} · ${dietModalityLabel}). Puoi comunque registrare ciò che mangi e la tua idratazione.`
                        : `Prescrição original preservada (${dietSafety.sourceLabel} · ${dietModalityLabel}). Seu registro de consumo real e hidratação continuam livres.`}
                  </p>
                </div>
              </div>

              {dietSafety.requiresProfessionalReview && (
                <div className="rounded-xl bg-white/80 dark:bg-slate-900/60 border border-rose-200/80 dark:border-rose-500/30 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-200">
                  {lang === 'en-US'
                    ? `Professional review requested${dietSafety.authorName ? ` (${dietSafety.authorName})` : ''}: GUTO kept the original plan intact without auto-overwriting it.`
                    : lang === 'it-IT'
                      ? `Revisione professionale richiesta${dietSafety.authorName ? ` (${dietSafety.authorName})` : ''}: GUTO ha mantenuto intatto il piano originale senza sovrascriverlo.`
                      : `Encaminhado para revisão profissional${dietSafety.authorName ? ` (${dietSafety.authorName})` : ''}: a prescrição original foi mantida intacta e não será exibida como recomendação ativa até a revisão.`}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {onAskGuto && dietSafety.requiresFoodReadinessConfirmation && (
                  <button
                    type="button"
                    data-testid="diet-confirm-food-readiness-cta"
                    onClick={() =>
                      onAskGuto(
                        lang === 'en-US'
                          ? 'I want to confirm my food restrictions and preferences before unlocking my meal plan.'
                          : lang === 'it-IT'
                            ? 'Voglio confermare le mie restrizioni e preferenze alimentari prima di sbloccare la dieta.'
                            : 'Quero confirmar minhas restrições e preferências alimentares antes de liberar a dieta.',
                      )
                    }
                    className="rounded-full guto-cyan-cta px-3 py-1.5 text-[10.5px] font-extrabold cursor-pointer"
                  >
                    {lang === 'en-US'
                      ? 'Confirm in Chat'
                      : lang === 'it-IT'
                        ? 'Conferma in Chat'
                        : 'Confirmar no Chat'}
                  </button>
                )}

                {onAskGuto && dietSafety.pendingClarifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskGuto(
                        lang === 'en-US'
                          ? `I want to clarify my food restriction "${dietSafety.pendingClarifications[0].rawText}".`
                          : lang === 'it-IT'
                            ? `Voglio chiarire la mia restrizione alimentare "${dietSafety.pendingClarifications[0].rawText}".`
                            : `Quero esclarecer minha restrição alimentar "${dietSafety.pendingClarifications[0].rawText}".`,
                      )
                    }
                    className="rounded-full bg-amber-500 hover:bg-amber-600 text-white px-3 py-1.5 text-[10.5px] font-extrabold cursor-pointer"
                  >
                    {lang === 'en-US'
                      ? 'Clarify restriction'
                      : lang === 'it-IT'
                        ? 'Chiarisci restrizione'
                        : 'Esclarecer restrição'}
                  </button>
                )}

                {onAskGuto && dietSafety.canOfferSafeAlternatives && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskGuto(
                        lang === 'en-US'
                          ? 'My current diet conflicts with my confirmed food restriction. Can you build a verified safe alternative?'
                          : lang === 'it-IT'
                            ? 'Il piano attuale è in conflitto con la mia restrizione alimentare. Puoi proporre un’alternativa sicura?'
                            : 'Minha dieta atual conflita com minha restrição alimentar confirmada. Pode montar uma alternativa comprovadamente segura?',
                      )
                    }
                    className="rounded-full guto-cyan-cta px-3 py-1.5 text-[10.5px] font-extrabold cursor-pointer"
                  >
                    {lang === 'en-US'
                      ? 'Request safe alternative'
                      : lang === 'it-IT'
                        ? 'Chiedi alternativa sicura'
                        : 'Pedir alternativa segura'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDietSubTab('registro')}
                  className="rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#0D2235] dark:text-slate-100 px-3 py-1.5 text-[10.5px] font-bold cursor-pointer"
                >
                  {lang === 'en-US'
                    ? 'Log what I ate'
                    : lang === 'it-IT'
                      ? 'Registra consumo reale'
                      : 'Registrar consumo real'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowSuspendedArchive((prev) => !prev)}
                  className="rounded-full bg-transparent border border-rose-300/80 dark:border-rose-500/40 text-rose-800 dark:text-rose-200 px-3 py-1.5 text-[10.5px] font-bold cursor-pointer"
                >
                  {showSuspendedArchive
                    ? lang === 'en-US'
                      ? 'Hide suspended history'
                      : 'Ocultar consulta histórica'
                    : lang === 'en-US'
                      ? 'View suspended prescription (read-only)'
                      : 'Consultar prescrição suspensa (histórico)'}
                </button>
              </div>

              {showSuspendedArchive && (
                <div
                  data-testid="diet-suspended-history-archive"
                  className="pt-2 border-t border-rose-200/70 dark:border-rose-500/25 space-y-1.5"
                >
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-rose-700 dark:text-rose-300">
                    {lang === 'en-US'
                      ? 'Historical archive only — NOT recommended for consumption'
                      : 'Apenas consulta histórica — NÃO recomendada como cardápio ativo'}
                  </p>
                  {state.dietPlan.slots.map((slot) => {
                    const slotViolations = dietSafety.violations.filter(
                      (v) => v.slotCategory === slot.category || v.slotLabel === slot.label,
                    );
                    return (
                      <div
                        key={slot.category}
                        className="rounded-xl bg-white/70 dark:bg-slate-900/55 border border-slate-200/80 dark:border-slate-700/70 px-3 py-2 opacity-80"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                            {p2.dietCategories[slot.category] ?? slot.label} · {slot.targetTime}
                          </span>
                          {slotViolations.length > 0 && (
                            <span className="rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-200 px-2 py-0.5 text-[9px] font-extrabold uppercase">
                              {lang === 'en-US' ? 'Conflict blocked' : 'Conflito bloqueado'}
                            </span>
                          )}
                        </div>
                        <ul className="mt-1 space-y-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                          {slot.items.map((item) => {
                            const blocked = slotViolations.some((v) => v.foodName === item.name);
                            return (
                              <li
                                key={item.id}
                                className={blocked ? 'line-through text-rose-700 dark:text-rose-300 font-semibold' : ''}
                              >
                                {item.name} ({item.grams}g)
                                {blocked ? (lang === 'it-IT' ? ' — incompatibile con una restrizione attiva' : lang === 'en-US' ? ' — incompatible with an active restriction' : ' — incompatível com restrição ativa') : ''}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            state.dietPlan.slots.map((slot) => {
              const plannedKcal = slot.items.reduce((acc, i) => acc + i.calories, 0);
              const loggedItems = todayMeals.filter((m) => m.category === slot.category);
              const previewSummary = buildSlotPreviewSummary(slot.items);

              const slotDisplayName = p2.dietCategories[slot.category] ?? slot.label;
              return (
                <div
                  key={slot.category}
                  className="w-full guto-card rounded-[18px] px-2.5 py-2 flex items-center justify-between gap-2 hover:border-cyan-300/90 transition-all"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSlotCategory(slot.category)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-full bg-cyan-50/90 dark:bg-cyan-500/15 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center shrink-0">
                      {renderSlotIcon(slot.category)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-display text-xs font-extrabold tracking-wide text-[#0D2235] dark:text-white truncate">
                          {slotDisplayName}
                        </p>
                        {loggedItems.length > 0 && (
                          <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                        {slot.targetTime} · {previewSummary}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {onAskGuto && (
                      <button
                        type="button"
                        onClick={() => askGutoAboutMeal(slotDisplayName, previewSummary)}
                        aria-label={`Perguntar ao GUTO sobre ${slotDisplayName}`}
                        title={`Perguntar ao GUTO sobre ${slotDisplayName}`}
                        className="w-7 h-7 rounded-full bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="font-mono text-xs font-extrabold text-[#0D2235] dark:text-slate-100 tabular-nums">
                      {plannedKcal} <span className="text-[10px] font-normal text-slate-500">kcal</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedSlotCategory(slot.category)}
                      aria-label={`Abrir detalhes de ${slotDisplayName}`}
                      className="p-0.5 text-cyan-500 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Deterministic Food Substitution Calculator */}
      {dietSubTab === 'troca' && (
        <div className="flex-1 min-h-0 guto-card rounded-[20px] p-3.5 flex flex-col justify-between gap-2.5 overflow-y-auto">
          <div>
            <p className="text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-300">
              {p2.dietSubTitle}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {p2.dietSubApplyHint}
            </p>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2 text-[10px] font-bold uppercase text-slate-500">
                {p2.dietSubOriginalLabel}
                <select
                  value={origFood}
                  onChange={(e) => setOrigFood(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
                >
                  {DEMONSTRATIVE_NUTRITION_TABLE.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] font-bold uppercase text-slate-500">
                {p2.dietSubGramsLabel}
                <input
                  type="number"
                  min={10}
                  value={origGrams}
                  onChange={(e) => setOrigGrams(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-2 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
            </div>

            <label className="block text-[10px] font-bold uppercase text-slate-500">
              {p2.dietSubTargetLabel}
              <select
                value={subFood}
                onChange={(e) => setSubFood(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                {DEMONSTRATIVE_NUTRITION_TABLE.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {dietSafety.pendingClarifications.length > 0 ? (
            <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/55 border border-amber-200/80 dark:border-amber-500/30 px-3.5 py-3 text-xs text-amber-900 dark:text-amber-100">
              <p className="font-bold">
                {lang === 'en-US'
                  ? 'Clarify your pending food restriction before using substitutions.'
                  : 'Esclareça sua restrição alimentar pendente antes de usar substituições.'}
              </p>
            </div>
          ) : !substituteSafetyCheck.valid ? (
            <div className="rounded-2xl bg-rose-50/90 dark:bg-rose-950/55 border border-rose-200/80 dark:border-rose-500/30 px-3.5 py-3 text-xs text-rose-900 dark:text-rose-100">
              <p className="font-bold">
                {lang === 'en-US'
                  ? 'Blocked by food safety: this substitute conflicts with an active restriction.'
                  : 'Bloqueado por segurança alimentar: este substituto conflita com uma restrição ativa.'}
              </p>
            </div>
          ) : (
            subPreview.ok &&
            subPreview.original &&
            subPreview.substitute && (
              <div className="rounded-2xl bg-cyan-50/90 dark:bg-cyan-950/55 border border-cyan-200/80 dark:border-cyan-500/30 px-3.5 py-3 text-xs text-[#0D2235] dark:text-cyan-100">
                <p className="font-bold">
                  {subPreview.original.grams}g {subPreview.original.name} →{' '}
                  <span className="text-cyan-700 dark:text-cyan-300 font-mono">
                    {subPreview.substitute.grams}g {subPreview.substitute.name}
                  </span>
                </p>
                <p className="font-mono text-[10.5px] text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  {subPreview.substitute.calories} kcal ·{' '}
                  {subPreview.substitute.carbsGrams}g C · {subPreview.substitute.proteinGrams}g P
                </p>
              </div>
            )
          )}
        </div>
      )}

      {/* Tab 3: Log Meal Consumed Today */}
      {dietSubTab === 'registro' && (
        <form
          onSubmit={handleSubmitMeal}
          className="flex-1 min-h-0 guto-card rounded-[20px] p-3.5 flex flex-col justify-between gap-2 overflow-y-auto"
        >
          <p className="text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-300">
            {p2.dietQuickLogTitle}
          </p>

          <div className="space-y-2">
            <input
              type="text"
              placeholder={p2.dietQuickLogPlaceholder}
              value={name}
              onChange={(e) => handleQuickLogNameChange(e.target.value)}
              required
              className="w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs text-[#0D2235] dark:text-white"
            />

            <div className="grid grid-cols-2 gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MealCategory)}
                className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                {state.dietPlan.slots.map((g) => (
                  <option key={g.category} value={g.category}>
                    {p2.dietCategories[g.category] ?? g.label}
                  </option>
                ))}
              </select>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                aria-label="Meal time"
                className="rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-2 font-mono text-xs text-[#0D2235] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                Kcal
                <input
                  type="number"
                  min={0}
                  value={calories}
                  onChange={(e) => {
                    markMacrosManuallyEdited();
                    setCalories(e.target.value);
                  }}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {p2.dietProteinLabel.slice(0, 4)}
                <input
                  type="number"
                  min={0}
                  value={protein}
                  onChange={(e) => {
                    markMacrosManuallyEdited();
                    setProtein(e.target.value);
                  }}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {p2.dietCarbsLabel.slice(0, 5)}
                <input
                  type="number"
                  min={0}
                  value={carbs}
                  onChange={(e) => {
                    markMacrosManuallyEdited();
                    setCarbs(e.target.value);
                  }}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {p2.dietFatLabel.slice(0, 4)}
                <input
                  type="number"
                  min={0}
                  value={fat}
                  onChange={(e) => {
                    markMacrosManuallyEdited();
                    setFat(e.target.value);
                  }}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
            </div>
          </div>

          <button
            type="submit"
            className="w-full guto-cyan-cta py-2.5 rounded-full text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
          >
            {p2.dietQuickLogBtn}
          </button>
        </form>
      )}

      {/* In-Chamber Meal Slot Detail Sheet */}
      {selectedSlot && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-3.5 flex flex-col gap-2.5 overflow-hidden border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200/80 flex items-center justify-center shrink-0">
                {renderSlotIcon(selectedSlot.category)}
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-sm font-extrabold text-[#0D2235] dark:text-white truncate">
                  {p2.dietCategories[selectedSlot.category] ?? selectedSlot.label}
                </h2>
                <p className="text-[10px] font-mono text-cyan-700 dark:text-cyan-400">
                  {selectedSlot.targetTime}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSlotCategory(null)}
              aria-label="Close"
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400">
              {p2.dietOfficialPlanTitle} ({selectedSlot.items.length})
            </p>
            {selectedSlot.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl guto-card px-3 py-2 text-xs"
              >
                <span className="font-semibold text-[#0D2235] dark:text-white">{item.name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    {item.grams}g · {item.calories} kcal
                  </span>
                  {onAskGuto && (
                    <button
                      type="button"
                      onClick={() =>
                        askGutoAboutMeal(
                          `${p2.dietCategories[selectedSlot.category] ?? selectedSlot.label} — ${item.name}`,
                          `${item.grams}g (${item.calories} kcal)`,
                        )
                      }
                      aria-label={`Perguntar ao GUTO sobre ${item.name}`}
                      className="w-6 h-6 rounded-full bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200/80 flex items-center justify-center text-cyan-700 dark:text-cyan-300 cursor-pointer"
                    >
                      <HelpCircle className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {todayMeals.filter((m) => m.category === selectedSlot.category).length > 0 && (
              <div className="pt-2 space-y-1.5 border-t border-slate-200/70 dark:border-slate-800">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
                  {p2.dietTodayLogTitle}
                </p>
                {todayMeals
                  .filter((m) => m.category === selectedSlot.category)
                  .map((meal) => (
                    <div
                      key={meal.id}
                      className="flex items-start justify-between gap-2 rounded-xl bg-cyan-50/75 dark:bg-cyan-950/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0D2235] dark:text-white">
                          {meal.name}
                        </p>
                        <p className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {meal.time} · {meal.calories} kcal · {meal.proteinGrams}g P
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteMeal(meal.id)}
                        aria-label={`Remove ${meal.name}`}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="shrink-0 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setCategory(selectedSlot.category);
                setSelectedSlotCategory(null);
                setDietSubTab('registro');
              }}
              className="flex-1 guto-cyan-cta rounded-full py-2.5 text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
            >
              {p2.dietLogMealBtn}
            </button>
          </div>
        </div>
      )}

      {/* In-Chamber Diet Notes Sheet */}
      {notesSheetOpen && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col gap-3 overflow-hidden border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.1em] text-[#0D2235] dark:text-white">
              {p2.dietObservationsTitle}
            </h2>
            <button
              type="button"
              onClick={() => setNotesSheetOpen(false)}
              aria-label="Close"
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
            <p className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
              {state.dietPlan.sourceLabel} · {p2.dietWaterGoalPrefix}{' '}
              {(state.settings.waterMl / 1000).toFixed(1)}L/d
            </p>
            {dietNotes.length === 0 ? (
              <p className="text-xs text-slate-500">{p2.dietNoObservations}</p>
            ) : (
              dietNotes.map((mem) => (
                <div
                  key={mem.id}
                  className="guto-card rounded-xl px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
                >
                  <span className="font-extrabold uppercase text-[10px] tracking-wider text-cyan-700 dark:text-cyan-400 mr-1.5">
                    {mem.badge}:
                  </span>
                  {mem.content}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
