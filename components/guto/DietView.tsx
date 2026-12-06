'use client';

import { useState } from 'react';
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
  generateDeterministicId,
  getActiveMemories,
} from '@/lib/guto-engine';
import { getPhase2Copy } from '@/lib/guto-i18n';
import { getActiveOperationalFacts } from '@/lib/guto-memory';
import {
  DEMONSTRATIVE_NUTRITION_TABLE,
  calculateFoodSubstitution,
} from '@/lib/guto-nutrition-kb';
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
  const dietModalityLabel =
    state.dietPlan.modality === 'professional'
      ? 'Profissional'
      : state.dietPlan.modality === 'collaboration'
        ? 'Colaboração'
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

  // Temporary substitution calculator (never mutates official plan)
  const [origFood, setOrigFood] = useState('arroz_cozido');
  const [origGrams, setOrigGrams] = useState('150');
  const [subFood, setSubFood] = useState('polenta_cozida');

  const [name, setName] = useState('');
  const [category, setCategory] = useState<MealCategory>('almoco');
  const [calories, setCalories] = useState('520');
  const [protein, setProtein] = useState('42');
  const [carbs, setCarbs] = useState('54');
  const [fat, setFat] = useState('14');
  const [time, setTime] = useState('13:00');

  const selectedSlot = state.dietPlan.slots.find((s) => s.category === selectedSlotCategory) ?? null;

  const subPreview = calculateFoodSubstitution({
    originalFoodQuery: origFood,
    originalGrams: Math.max(10, Number(origGrams) || 150),
    substituteFoodQuery: subFood,
    lactoseRestricted: dietNotes.some((m) => m.content.toLowerCase().includes('lactose') || m.content.toLowerCase().includes('lattosio')),
  });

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

      {/* Tab 1: Prescribed Meal Slots */}
      {dietSubTab === 'plano' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-0.5">
          {state.dietPlan.slots.map((slot) => {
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
          })}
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

          {subPreview.ok && subPreview.original && subPreview.substitute && (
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
              onChange={(e) => setName(e.target.value)}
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
                  onChange={(e) => setCalories(e.target.value)}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {p2.dietProteinLabel.slice(0, 4)}
                <input
                  type="number"
                  min={0}
                  value={protein}
                  onChange={(e) => setProtein(e.target.value)}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {p2.dietCarbsLabel.slice(0, 5)}
                <input
                  type="number"
                  min={0}
                  value={carbs}
                  onChange={(e) => setCarbs(e.target.value)}
                  className="mt-0.5 w-full rounded-xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2 py-1.5 font-mono text-xs text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {p2.dietFatLabel.slice(0, 4)}
                <input
                  type="number"
                  min={0}
                  value={fat}
                  onChange={(e) => setFat(e.target.value)}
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
