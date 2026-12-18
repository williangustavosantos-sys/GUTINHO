'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Plus, Search, Trash2 } from 'lucide-react';
import {
  getExerciseName,
  ValidatedExerciseCatalog,
  type CatalogExercise,
} from '@/lib/guto-exercise-catalog';
import type { AppLanguage, WeeklyPlanDay, WorkoutExercise } from '@/lib/guto-types';

// Est.5 (i18n): todo o texto visível deste editor segue o idioma do aluno.
const MUSCLE_FILTERS: Array<{ id: string; labels: Record<AppLanguage, string> }> = [
  { id: 'all', labels: { 'pt-BR': 'Todos (89)', 'it-IT': 'Tutti (89)', 'en-US': 'All (89)' } },
  { id: 'peito', labels: { 'pt-BR': 'Peito', 'it-IT': 'Petto', 'en-US': 'Chest' } },
  { id: 'costas', labels: { 'pt-BR': 'Costas', 'it-IT': 'Schiena', 'en-US': 'Back' } },
  { id: 'ombro', labels: { 'pt-BR': 'Ombro', 'it-IT': 'Spalle', 'en-US': 'Shoulders' } },
  { id: 'pernas', labels: { 'pt-BR': 'Pernas', 'it-IT': 'Gambe', 'en-US': 'Legs' } },
  { id: 'bracos', labels: { 'pt-BR': 'Braços', 'it-IT': 'Braccia', 'en-US': 'Arms' } },
  { id: 'abdomen', labels: { 'pt-BR': 'Abdômen', 'it-IT': 'Addome', 'en-US': 'Abs' } },
  { id: 'aquecimento', labels: { 'pt-BR': 'Aquecimento', 'it-IT': 'Riscaldamento', 'en-US': 'Warm-up' } },
];

const TECHNIQUE_OPTIONS: Array<{
  value: NonNullable<WorkoutExercise['techniqueType']>;
  labels: Record<AppLanguage, string>;
}> = [
  { value: 'STRAIGHT_SET', labels: { 'pt-BR': 'Série Padrão', 'it-IT': 'Serie standard', 'en-US': 'Straight set' } },
  { value: 'SUPERSET', labels: { 'pt-BR': 'Bi-set / Superset', 'it-IT': 'Superserie / Bi-set', 'en-US': 'Superset / Bi-set' } },
  { value: 'DROP_SET', labels: { 'pt-BR': 'Drop-set (ext.)', 'it-IT': 'Drop-set (est.)', 'en-US': 'Drop set (ext.)' } },
  { value: 'REST_PAUSE', labels: { 'pt-BR': 'Rest-pause (ext.)', 'it-IT': 'Rest-pause (est.)', 'en-US': 'Rest-pause (ext.)' } },
];

const EDITOR_COPY: Record<
  AppLanguage,
  {
    durationTitle: string;
    rest: string;
    exerc: string;
    emptyDay: string;
    sets: string;
    technique: string;
    moveUp: string;
    moveDown: string;
    remove: string;
    closeCatalog: string;
    addFromCatalog: string;
    searchPlaceholder: string;
    general: string;
    functional: string;
    level: string;
    avoid: string;
    muscles: string;
  }
> = {
  'pt-BR': {
    durationTitle: 'Duração em minutos',
    rest: 'Descanso',
    exerc: 'exerc.',
    emptyDay: 'Nenhum exercício neste dia. Adicione abaixo usando o catálogo profissional de 89 exercícios.',
    sets: 'Séries',
    technique: 'Técnica',
    moveUp: 'Subir',
    moveDown: 'Descer',
    remove: 'Remover exercício',
    closeCatalog: 'Fechar catálogo de 89 exercícios',
    addFromCatalog: 'Adicionar exercício do catálogo profissional (89)',
    searchPlaceholder: 'Buscar em PT / IT / EN (ex: supino, squat, rematore)...',
    general: 'geral',
    functional: 'funcional',
    level: 'Nível',
    avoid: 'Evitar se',
    muscles: 'Músculos',
  },
  'it-IT': {
    durationTitle: 'Durata in minuti',
    rest: 'Riposo',
    exerc: 'eserc.',
    emptyDay: 'Nessun esercizio in questo giorno. Aggiungilo sotto dal catalogo professionale di 89 esercizi.',
    sets: 'Serie',
    technique: 'Tecnica',
    moveUp: 'Su',
    moveDown: 'Giù',
    remove: 'Rimuovi esercizio',
    closeCatalog: 'Chiudi catalogo di 89 esercizi',
    addFromCatalog: 'Aggiungi esercizio dal catalogo professionale (89)',
    searchPlaceholder: 'Cerca in PT / IT / EN (es: panca, squat, rematore)...',
    general: 'generale',
    functional: 'funzionale',
    level: 'Livello',
    avoid: 'Evitare se',
    muscles: 'Muscoli',
  },
  'en-US': {
    durationTitle: 'Duration in minutes',
    rest: 'Rest',
    exerc: 'exerc.',
    emptyDay: 'No exercises on this day. Add below from the professional catalog of 89 exercises.',
    sets: 'Sets',
    technique: 'Technique',
    moveUp: 'Move up',
    moveDown: 'Move down',
    remove: 'Remove exercise',
    closeCatalog: 'Close catalog of 89 exercises',
    addFromCatalog: 'Add exercise from the professional catalog (89)',
    searchPlaceholder: 'Search in PT / IT / EN (e.g. bench, squat, row)...',
    general: 'general',
    functional: 'functional',
    level: 'Level',
    avoid: 'Avoid if',
    muscles: 'Muscles',
  },
};

interface CoachExerciseEditorProps {
  day: WeeklyPlanDay;
  dayLabel: string;
  studentLanguage: AppLanguage;
  onChangeDay: (updated: WeeklyPlanDay) => void;
}

export default function CoachExerciseEditor({
  day,
  dayLabel,
  studentLanguage,
  onChangeDay,
}: CoachExerciseEditorProps) {
  const c = EDITOR_COPY[studentLanguage];
  const muscleLabel = (id: string) =>
    MUSCLE_FILTERS.find((m) => m.id === id)?.labels[studentLanguage] ?? id;
  const [expanded, setExpanded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState<string>('all');

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ValidatedExerciseCatalog.filter((ex) => {
      if (muscleFilter !== 'all' && ex.muscleGroup !== muscleFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        ex.namesByLanguage['pt-BR'],
        ex.namesByLanguage['it-IT'],
        ex.namesByLanguage['en-US'],
        ...ex.aliasesByLanguage['pt-BR'],
        ...ex.aliasesByLanguage['it-IT'],
        ...ex.aliasesByLanguage['en-US'],
        ex.muscleGroup,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    }).slice(0, 18);
  }, [searchQuery, muscleFilter]);

  function addExerciseFromCatalog(entry: CatalogExercise) {
    let suffix = day.exercises.length + 1;
    let id = `coach-${day.dayOfWeek}-${entry.id}-${suffix}`;
    while (day.exercises.some((ex) => ex.id === id)) {
      suffix += 1;
      id = `coach-${day.dayOfWeek}-${entry.id}-${suffix}`;
    }
    const isBodyweight = (entry.equipment ?? '').toLowerCase().includes('peso_corporal') || entry.equipment === 'bodyweight';
    const newExercise: WorkoutExercise = {
      id,
      catalogId: entry.id,
      kbId: entry.id,
      name: getExerciseName(entry.id, studentLanguage),
      muscleGroup: entry.muscleGroup,
      techniqueType: 'STRAIGHT_SET',
      repRangeLow: 8,
      repRangeHigh: 12,
      restSeconds: 75,
      sets: [1, 2, 3].map((n) => ({
        id: `${id}-s${n}`,
        reps: 10,
        weightKg: isBodyweight ? 0 : 20,
        completed: false,
      })),
    };
    onChangeDay({
      ...day,
      isRestDay: false,
      durationMin: Math.max(30, day.durationMin || 45),
      exercises: [...day.exercises, newExercise],
    });
    setPickerOpen(false);
    setSearchQuery('');
  }

  function updateExercise(exIndex: number, patch: Partial<WorkoutExercise>) {
    const next = [...day.exercises];
    next[exIndex] = { ...next[exIndex], ...patch };
    onChangeDay({ ...day, exercises: next });
  }

  function updateSetsTemplate(
    exIndex: number,
    setsCount: number,
    reps: number,
    weightKg: number,
  ) {
    const target = day.exercises[exIndex];
    if (!target) return;
    const safeCount = Math.max(1, Math.min(8, Math.round(setsCount)));
    const safeReps = Math.max(1, Math.min(100, Math.round(reps)));
    const safeWeight = Math.max(0, Number(weightKg) || 0);
    const nextSets = Array.from({ length: safeCount }, (_, i) => ({
      id: `${target.id}-s${i + 1}`,
      reps: safeReps,
      weightKg: safeWeight,
      completed: false,
    }));
    updateExercise(exIndex, {
      sets: nextSets,
      repRangeLow: Math.max(4, safeReps - 2),
      repRangeHigh: safeReps + 2,
    });
  }

  function moveExercise(exIndex: number, delta: -1 | 1) {
    const targetIdx = exIndex + delta;
    if (targetIdx < 0 || targetIdx >= day.exercises.length) return;
    const next = [...day.exercises];
    const [item] = next.splice(exIndex, 1);
    next.splice(targetIdx, 0, item);
    onChangeDay({ ...day, exercises: next });
  }

  function removeExercise(exIndex: number) {
    const next = day.exercises.filter((_, i) => i !== exIndex);
    onChangeDay({ ...day, exercises: next });
  }

  return (
    <div className="guto-card rounded-2xl p-2.5 space-y-2 text-xs">
      <div className="grid sm:grid-cols-12 gap-2 items-center">
        <span className="sm:col-span-1 font-mono font-extrabold text-cyan-700 dark:text-cyan-300">
          {dayLabel}
        </span>
        <input
          type="text"
          value={day.title}
          onChange={(e) => onChangeDay({ ...day, title: e.target.value })}
          className="sm:col-span-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-semibold"
        />
        <input
          type="text"
          value={day.focus}
          onChange={(e) => onChangeDay({ ...day, focus: e.target.value })}
          className="sm:col-span-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs"
        />
        <input
          type="number"
          min={0}
          max={120}
          disabled={day.isRestDay}
          value={day.durationMin}
          onChange={(e) =>
            onChangeDay({
              ...day,
              durationMin: Math.max(0, Number(e.target.value) || 0),
            })
          }
          className="sm:col-span-1 min-w-[54px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1 py-1 text-center font-mono text-xs tabular-nums disabled:opacity-50"
          title={c.durationTitle}
        />
        <label className="sm:col-span-2 inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer">
          <input
            type="checkbox"
            checked={day.isRestDay}
            onChange={(e) =>
              onChangeDay({
                ...day,
                isRestDay: e.target.checked,
                durationMin: e.target.checked ? 0 : Math.max(30, day.durationMin || 45),
              })
            }
            className="accent-cyan-500"
          />
          {c.rest}
        </label>
        <button
          type="button"
          disabled={day.isRestDay}
          onClick={() => setExpanded((v) => !v)}
          className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg border border-cyan-300/70 dark:border-cyan-700/70 bg-cyan-50/70 dark:bg-cyan-950/30 px-2 py-1 text-[11px] font-extrabold text-cyan-800 dark:text-cyan-200 disabled:opacity-40 cursor-pointer"
        >
          <span>{day.exercises.length} {c.exerc}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded && !day.isRestDay && (
        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2">
          {day.exercises.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              {c.emptyDay}
            </p>
          ) : (
            <div className="space-y-1.5">
              {day.exercises.map((ex, idx) => {
                const setsCount = ex.sets.length || 3;
                const reps = ex.sets[0]?.reps ?? 10;
                const weightKg = ex.sets[0]?.weightKg ?? 0;
                return (
                  <div
                    key={ex.id}
                    className="rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/80 p-2 grid sm:grid-cols-12 gap-1.5 items-center"
                  >
                    <div className="sm:col-span-4 min-w-0">
                      <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        {idx + 1}. {ex.name}
                      </p>
                      <p className="text-[10px] text-slate-500 uppercase tracking-wide">
                        {muscleLabel(ex.muscleGroup)}
                      </p>
                    </div>
                    <label className="sm:col-span-1 flex flex-col text-[9.5px] font-bold text-slate-500">
                      {c.sets}
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={setsCount}
                        onChange={(e) =>
                          updateSetsTemplate(idx, Number(e.target.value) || 1, reps, weightKg)
                        }
                        className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 px-1 py-0.5 text-center font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="sm:col-span-1 flex flex-col text-[9.5px] font-bold text-slate-500">
                      Reps
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={reps}
                        onChange={(e) =>
                          updateSetsTemplate(idx, setsCount, Number(e.target.value) || 8, weightKg)
                        }
                        className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 px-1 py-0.5 text-center font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="sm:col-span-1 flex flex-col text-[9.5px] font-bold text-slate-500">
                      Kg
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={weightKg}
                        onChange={(e) =>
                          updateSetsTemplate(idx, setsCount, reps, Number(e.target.value) || 0)
                        }
                        className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 px-1 py-0.5 text-center font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="sm:col-span-3 flex flex-col text-[9.5px] font-bold text-slate-500">
                      {c.technique}
                      <select
                        value={ex.techniqueType ?? 'STRAIGHT_SET'}
                        onChange={(e) =>
                          updateExercise(idx, {
                            techniqueType: e.target.value as WorkoutExercise['techniqueType'],
                          })
                        }
                        className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[11px] text-slate-900 dark:text-slate-100"
                      >
                        {TECHNIQUE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.labels[studentLanguage]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="sm:col-span-2 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => moveExercise(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        title={c.moveUp}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveExercise(idx, 1)}
                        disabled={idx === day.exercises.length - 1}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        title={c.moveDown}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeExercise(idx)}
                        className="p-1 rounded text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                        title={c.remove}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-cyan-400 dark:border-cyan-700 px-3 py-1.5 text-[11px] font-extrabold text-cyan-800 dark:text-cyan-200 hover:bg-cyan-50/70 dark:hover:bg-cyan-950/40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {pickerOpen
                ? c.closeCatalog
                : c.addFromCatalog}
            </button>

            {pickerOpen && (
              <div className="rounded-xl bg-white dark:bg-slate-950 border border-cyan-200 dark:border-slate-700 p-2.5 space-y-2">
                <div className="flex flex-wrap gap-2 items-center">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={c.searchPlaceholder}
                      className="w-full rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 pl-8 pr-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <select
                    value={muscleFilter}
                    onChange={(e) => setMuscleFilter(e.target.value)}
                    className="rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    {MUSCLE_FILTERS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.labels[studentLanguage]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="max-h-48 overflow-y-auto grid sm:grid-cols-2 gap-1.5">
                  {filteredCatalog.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => addExerciseFromCatalog(ex)}
                      className="text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-cyan-400 dark:hover:border-cyan-600 px-2.5 py-1.5 transition cursor-pointer"
                    >
                      <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        {getExerciseName(ex.id, studentLanguage)}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {muscleLabel(ex.muscleGroup)} · {ex.equipment ?? c.general} · {ex.movementPattern ?? c.functional}
                        {ex.level ? ` · ${c.level}: ${ex.level}` : ''}
                      </p>
                      {(ex.primaryMuscles?.length || ex.avoidIfTags?.length) ? (
                        <p className="text-[10px] text-slate-500">
                          {ex.primaryMuscles?.length
                            ? `${c.muscles}: ${ex.primaryMuscles.join(', ')}${ex.secondaryMuscles?.length ? ` (+ ${ex.secondaryMuscles.join(', ')})` : ''}`
                            : ''}
                          {ex.avoidIfTags?.length
                            ? `${ex.primaryMuscles?.length ? ' · ' : ''}${c.avoid}: ${ex.avoidIfTags.join(', ')}`
                            : ''}
                        </p>
                      ) : null}
                      {ex.instructionsByLanguage?.[studentLanguage]?.length ? (
                        <p className="text-[10px] text-slate-400 line-clamp-2">
                          {ex.instructionsByLanguage[studentLanguage].join(' ')}
                        </p>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
