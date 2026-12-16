'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CoachStudentSafeView } from '@/lib/guto-studio';
import type { AppLanguage, MealCategory, PrescribedMealSlot } from '@/lib/guto-types';

type FoodInfo = {
  key: string;
  name: string;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  containsGluten?: boolean;
};

const CATEGORIES: { value: MealCategory; labels: Record<AppLanguage, string> }[] = [
  { value: 'cafe', labels: { 'pt-BR': 'Café da manhã', 'it-IT': 'Colazione', 'en-US': 'Breakfast' } },
  { value: 'almoco', labels: { 'pt-BR': 'Almoço', 'it-IT': 'Pranzo', 'en-US': 'Lunch' } },
  { value: 'lanche', labels: { 'pt-BR': 'Lanche', 'it-IT': 'Spuntino', 'en-US': 'Snack' } },
  { value: 'jantar', labels: { 'pt-BR': 'Jantar', 'it-IT': 'Cena', 'en-US': 'Dinner' } },
  { value: 'pos_treino', labels: { 'pt-BR': 'Pós-treino', 'it-IT': 'Post-allenamento', 'en-US': 'Post-workout' } },
];

/**
 * Editor de dieta oficial alimento-a-alimento (Gate 15A).
 * Orçamento vivo: os totais são PRÉVIA calculada do catálogo; os números
 * oficiais nascem no servidor (recalculatePrescribedSlots). Exceder o
 * orçamento calórico do aluno exige justificativa escrita para publicar.
 */
export default function DietEditor(props: {
  language?: AppLanguage;
  userId: string;
  authorName: string;
  initialSlots: PrescribedMealSlot[];
  targets: CoachStudentSafeView['nutritionTargets'];
  onPublished: (view: CoachStudentSafeView) => void;
}) {
  const { targets } = props;
  const lang = props.language ?? 'pt-BR';
  const L = (pt: string, it: string, en: string): string =>
    lang === 'it-IT' ? it : lang === 'en-US' ? en : pt;
  const [slots, setSlots] = useState<PrescribedMealSlot[]>(() =>
    props.initialSlots.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i })) })),
  );
  const [foodInfo, setFoodInfo] = useState<Record<string, FoodInfo>>({});
  const [queries, setQueries] = useState<Record<number, string>>({});
  const [results, setResults] = useState<Record<number, FoodInfo[]>>({});
  const [justification, setJustification] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Precifica os itens já presentes na dieta atual.
  useEffect(() => {
    const keys = Array.from(new Set(slots.flatMap((s) => s.items.map((i) => i.foodKey)))).filter(Boolean);
    if (keys.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/studio/foods?keys=${encodeURIComponent(keys.join(','))}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as { ok?: boolean; foods?: FoodInfo[] };
        if (!cancelled && data.ok && data.foods) {
          setFoodInfo((prev) => {
            const next = { ...prev };
            for (const f of data.foods ?? []) next[f.key] = f;
            return next;
          });
        }
      } catch {
        /* prévia indisponível não bloqueia a edição */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totals = useMemo(() => {
    const acc = { calories: 0, proteinGrams: 0, carbsGrams: 0, fatGrams: 0 };
    let unknown = 0;
    for (const slot of slots) {
      for (const item of slot.items) {
        const info = foodInfo[item.foodKey];
        if (!info) {
          unknown += 1;
          continue;
        }
        const factor = item.grams / 100;
        acc.calories += info.calories * factor;
        acc.proteinGrams += info.proteinGrams * factor;
        acc.carbsGrams += info.carbsGrams * factor;
        acc.fatGrams += info.fatGrams * factor;
      }
    }
    return { ...acc, unknown };
  }, [slots, foodInfo]);

  const overBudget = Math.round(totals.calories) > targets.dailyCalories;
  const justificationOk = justification.trim().length >= 8;
  const hasEmptySlot = slots.some((s) => s.items.length === 0);
  const canPublish =
    !busy && slots.length > 0 && !hasEmptySlot && (!overBudget || justificationOk);

  async function search(slotIdx: number, q: string) {
    setQueries((prev) => ({ ...prev, [slotIdx]: q }));
    if (q.trim().length < 2) {
      setResults((prev) => ({ ...prev, [slotIdx]: [] }));
      return;
    }
    try {
      const res = await fetch(`/api/studio/foods?q=${encodeURIComponent(q.trim())}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as { ok?: boolean; foods?: FoodInfo[] };
      if (data.ok && data.foods) {
        setResults((prev) => ({ ...prev, [slotIdx]: data.foods ?? [] }));
        setFoodInfo((prev) => {
          const next = { ...prev };
          for (const f of data.foods ?? []) next[f.key] = f;
          return next;
        });
      }
    } catch {
      /* busca é apoio; falha silenciosa */
    }
  }

  function addItem(slotIdx: number, food: FoodInfo) {
    setSlots((prev) =>
      prev.map((slot, i) =>
        i === slotIdx
          ? {
              ...slot,
              items: [
                ...slot.items,
                {
                  id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  foodKey: food.key,
                  name: food.name,
                  grams: 100,
                  calories: 0,
                  proteinGrams: 0,
                  carbsGrams: 0,
                  fatGrams: 0,
                },
              ],
            }
          : slot,
      ),
    );
    setQueries((prev) => ({ ...prev, [slotIdx]: '' }));
    setResults((prev) => ({ ...prev, [slotIdx]: [] }));
  }

  function updateItem(slotIdx: number, itemId: string, grams: number) {
    setSlots((prev) =>
      prev.map((slot, i) =>
        i === slotIdx
          ? {
              ...slot,
              items: slot.items.map((it) =>
                it.id === itemId ? { ...it, grams: Math.max(0, Math.round(grams) || 0) } : it,
              ),
            }
          : slot,
      ),
    );
  }

  function removeItem(slotIdx: number, itemId: string) {
    setSlots((prev) =>
      prev.map((slot, i) =>
        i === slotIdx ? { ...slot, items: slot.items.filter((it) => it.id !== itemId) } : slot,
      ),
    );
  }

  function addSlot() {
    setSlots((prev) => [
      ...prev,
      { category: 'lanche', label: L('Nova refeição', 'Nuovo pasto', 'New meal'), targetTime: '16:00', items: [] },
    ]);
  }

  function removeSlot(slotIdx: number) {
    setSlots((prev) => prev.filter((_, i) => i !== slotIdx));
  }

  async function publish() {
    if (!canPublish) return;
    setBusy(true);
    setError(null);
    try {
      const baseLabel = `Dieta Oficial (${props.authorName})`;
      const sourceLabel = overBudget
        ? `${baseLabel} — ajuste justificado: ${justification.trim()}`
        : baseLabel;
      const res = await fetch(`/api/studio/coach/students/${encodeURIComponent(props.userId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_official_diet', slots, sourceLabel }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        view?: CoachStudentSafeView;
        error?: string;
        violations?: string[];
      };
      if (!res.ok || !data.view) {
        setError(
          [data.error ?? 'Erro ao publicar a dieta.', ...(data.violations ?? [])].join(' '),
        );
        return;
      }
      setDone(true);
      props.onPublished(data.view);
    } finally {
      setBusy(false);
    }
  }

  const balance = targets.dailyCalories - Math.round(totals.calories);

  return (
    <div className="space-y-3 rounded-2xl border border-cyan-200/70 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-extrabold text-cyan-900 dark:text-cyan-200">
          {L('Editor de dieta oficial — alimento a alimento', 'Editor dieta ufficiale — alimento per alimento', 'Official diet editor — food by food')}
        </p>
        <p className="font-mono text-[11px]">
          {L('Prévia:', 'Anteprima:', 'Preview:')}{' '}{Math.round(totals.calories)} / {targets.dailyCalories} kcal · P{' '}
          {Math.round(totals.proteinGrams)}g · C {Math.round(totals.carbsGrams)}g · G{' '}
          {Math.round(totals.fatGrams)}g
        </p>
      </div>
      <p className={overBudget ? 'font-bold text-red-600' : 'font-bold text-emerald-600'}>
        {overBudget
          ? L(`Acima do orçamento em ${Math.abs(balance)} kcal — publicar exige justificativa.`, `Sopra il budget di ${Math.abs(balance)} kcal — la pubblicazione richiede una giustificazione.`, `${Math.abs(balance)} kcal over budget — publishing requires a justification.`)
          : L(`Saldo do orçamento: ${balance} kcal.`, `Saldo del budget: ${balance} kcal.`, `Budget balance: ${balance} kcal.`)}
        {totals.unknown > 0
          ? L(` ${totals.unknown} item(ns) fora do catálogo não entram na prévia; o servidor mantém os valores do autor.`, ` ${totals.unknown} elementi fuori catalogo non entrano nella anteprima; il server mantiene i valori dello autore.`, ` ${totals.unknown} off-catalog item(s) are not in the preview; the server keeps the author values.`)
          : ''}
      </p>

      {slots.map((slot, slotIdx) => (
        <div key={slotIdx} className="space-y-1.5 rounded-xl border border-slate-200 dark:border-slate-700 p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={slot.category}
              onChange={(e) =>
                setSlots((prev) =>
                  prev.map((s, i) =>
                    i === slotIdx ? { ...s, category: e.target.value as MealCategory } : s,
                  ),
                )
              }
              className="rounded-md border px-1.5 py-1 text-[11px]"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.labels[lang]}
                </option>
              ))}
            </select>
            <input
              value={slot.label}
              onChange={(e) =>
                setSlots((prev) =>
                  prev.map((s, i) => (i === slotIdx ? { ...s, label: e.target.value } : s)),
                )
              }
              className="w-36 rounded-md border px-1.5 py-1 text-[11px]"
            />
            <input
              value={slot.targetTime}
              onChange={(e) =>
                setSlots((prev) =>
                  prev.map((s, i) => (i === slotIdx ? { ...s, targetTime: e.target.value } : s)),
                )
              }
              className="w-16 rounded-md border px-1.5 py-1 text-[11px]"
            />
            <button
              type="button"
              onClick={() => removeSlot(slotIdx)}
              className="ml-auto text-[11px] font-bold text-red-600 cursor-pointer"
            >
              {L('Remover refeição', 'Rimuovi pasto', 'Remove meal')}
            </button>
          </div>
          {slot.items.map((item) => {
            const info = foodInfo[item.foodKey];
            return (
              <div key={item.id} className="flex flex-wrap items-center gap-1.5">
                <span className="min-w-40 flex-1 truncate font-semibold">{item.name}</span>
                <input
                  type="number"
                  min={0}
                  value={item.grams}
                  onChange={(e) => updateItem(slotIdx, item.id, Number(e.target.value))}
                  className="w-20 rounded-md border px-1.5 py-1 text-[11px]"
                />
                <span className="text-[11px] text-slate-500">g</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {info
                    ? `${Math.round((info.calories * item.grams) / 100)} kcal`
                    : L('fora do catálogo', 'fuori catalogo', 'off-catalog')}
                </span>
                <button
                  type="button"
                  onClick={() => removeItem(slotIdx, item.id)}
                  className="text-[11px] font-bold text-red-600 cursor-pointer"
                >
                  ×
                </button>
              </div>
            );
          })}
          <div className="relative">
            <input
              value={queries[slotIdx] ?? ''}
              onChange={(e) => void search(slotIdx, e.target.value)}
              placeholder={L('Buscar alimento no catálogo…', 'Cerca alimento nel catalogo…', 'Search food in the catalog…')}
              className="w-full rounded-md border px-2 py-1.5 text-[11px]"
            />
            {(results[slotIdx] ?? []).length > 0 && (
              <div className="absolute z-10 mt-1 max-h-44 w-full overflow-auto rounded-md border bg-white dark:bg-slate-900 shadow">
                {(results[slotIdx] ?? []).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => addItem(slotIdx, f)}
                    className="block w-full px-2 py-1.5 text-left text-[11px] hover:bg-cyan-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {f.name} — {f.calories} kcal/100g
                    {f.containsGluten ? L(' · contém glúten', ' · contiene glutine', ' · contains gluten') : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={addSlot}
        className="guto-cyan-outline rounded-full px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
      >
        {L('+ Adicionar refeição', '+ Aggiungi pasto', '+ Add meal')}
      </button>

      {overBudget && (
        <textarea
          value={justification}
          onChange={(e) => setJustification(e.target.value)}
          placeholder={L('Justificativa do ajuste acima do orçamento (obrigatória para publicar)', 'Giustificazione dello sforamento del budget (obbligatoria per pubblicare)', 'Justification for the over-budget adjustment (required to publish)')}
          className="w-full rounded-md border px-2 py-1.5 text-[11px]"
          rows={2}
        />
      )}
      {hasEmptySlot && (
        <p className="text-[11px] font-bold text-amber-600">
          {L('Toda refeição precisa de pelo menos um alimento para publicar.', 'Ogni pasto deve avere almeno un alimento per essere pubblicato.', 'Every meal needs at least one food to publish.')}
        </p>
      )}
      {error && <p className="text-[11px] font-bold text-red-600">{error}</p>}
      {done && (
        <p className="text-[11px] font-bold text-emerald-600">
          Dieta publicada — os macros oficiais foram recalculados no servidor.
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canPublish}
          onClick={() => void publish()}
          className="rounded-full bg-cyan-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40 cursor-pointer"
        >
          {busy ? 'Publicando…' : 'Publicar dieta oficial'}
        </button>
        <span className="text-[10.5px] text-slate-500">
          {L('Os números oficiais são recalculados no servidor a partir do catálogo.', 'I numeri ufficiali sono ricalcolati sul server dal catalogo.', 'Official numbers are recalculated on the server from the catalog.')}
        </span>
      </div>
    </div>
  );
}
