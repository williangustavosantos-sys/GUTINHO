'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  History,
  Pencil,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateFreeWindows,
  calculateStreakDays,
  detectScheduleConflicts,
  generateDeterministicId,
  normalizeMemoriesForDate,
  parseTimeToMinutes,
  sortCommitmentsChronologically,
  buildPercursoMaterialEvents,
} from '@/lib/guto-engine';
const MATERIAL_KIND_LABELS: Record<string, { pt: string; en: string; it: string }> = {
  commitment_created: { pt: 'Compromisso criado', en: 'Commitment created', it: 'Impegno creato' },
  commitment_rescheduled: { pt: 'Compromisso remarcado', en: 'Commitment rescheduled', it: 'Impegno riprogrammato' },
  commitment_cancelled: { pt: 'Compromisso cancelado', en: 'Commitment cancelled', it: 'Impegno annullato' },
  commitment_closed: { pt: 'Compromisso encerrado', en: 'Commitment closed', it: 'Impegno concluso' },
  workout_adapted: { pt: 'Treino adaptado', en: 'Workout adapted', it: 'Allenamento adattato' },
  workout_session: { pt: 'Treino realizado', en: 'Workout done', it: 'Allenamento svolto' },
  diet_updated: { pt: 'Dieta atualizada', en: 'Diet updated', it: 'Dieta aggiornata' },
  profile_updated: { pt: 'Perfil atualizado', en: 'Profile updated', it: 'Profilo aggiornato' },
  plan_updated: { pt: 'Plano atualizado', en: 'Plan updated', it: 'Piano aggiornato' },
  readiness_confirmed: { pt: 'Prontidão confirmada', en: 'Readiness confirmed', it: 'Prontezza confermata' },
  mission_outcome: { pt: 'Missão', en: 'Mission', it: 'Missione' },
  weekly_progression: { pt: 'Evolução semanal', en: 'Weekly progression', it: 'Evoluzione settimanale' },
};

import { getPhase2Copy } from '@/lib/guto-i18n';
import { getActiveOperationalFacts } from '@/lib/guto-memory';
import { shiftIsoDate } from '@/lib/guto-seed';
import type {
  Commitment,
  CommitmentCategory,
  CommitmentPriority,
  GutoState,
  MemoryCategory,
  MemoryEntry,
  MemoryScope,
} from '@/lib/guto-types';

interface JourneyViewProps {
  state: GutoState;
  initialSection?: 'calendario' | 'agenda' | 'historico';
  focusedCommitmentId?: string;
  focusedProposalId?: string;
  onConfirmProposal?: (proposalId: string) => void;
  onRejectProposal?: (proposalId: string) => void;
  onAddCommitment: (commitment: Commitment) => void;
  onToggleCommitment: (commitmentId: string) => void;
  onDeleteCommitment: (commitmentId: string) => void;
  onEditCommitment: (
    commitmentId: string,
    changes: { title?: string; date?: string; startTime?: string; endTime?: string },
  ) => void;
  onAddMemory: (memory: MemoryEntry) => void;
  onTogglePinMemory: (memoryId: string) => void;
  onDeleteMemory: (memoryId: string) => void;
}

function formatShortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return m && d ? `${d}/${m}` : iso;
}

function buildMonthGrid(year: number, monthIndex: number): Array<string | null> {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDay.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const cells: Array<string | null> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const mm = String(monthIndex + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    cells.push(`${year}-${mm}-${dd}`);
  }
  return cells;
}

export default function JourneyView({
  state,
  initialSection,
  focusedCommitmentId,
  focusedProposalId,
  onConfirmProposal,
  onRejectProposal,
  onAddCommitment,
  onToggleCommitment,
  onDeleteCommitment,
  onEditCommitment,
  onAddMemory,
  onTogglePinMemory,
  onDeleteMemory,
}: JourneyViewProps) {
  const [initYear, initMonth] = state.activeDate.split('-').map(Number);
  const [calYear, setCalYear] = useState(initYear || 2026);
  const [calMonthIdx, setCalMonthIdx] = useState(Math.max(0, Math.min(11, (initMonth || 1) - 1)));
  const [selectedDate, setSelectedDate] = useState(state.activeDate);

  const [sectionTab, setSectionTab] = useState<'calendario' | 'agenda' | 'historico'>(
    initialSection ?? (focusedCommitmentId || focusedProposalId ? 'agenda' : 'calendario'),
  );
  const [historyTab, setHistoryTab] = useState<'decisoes' | 'memoria'>('decisoes');
  // FECHAMENTO (§07): a aba de histórico mostra a HISTÓRIA MATERIAL
  // da Dupla projetada das fontes oficiais — não o log técnico.
  const materialEvents = buildPercursoMaterialEvents(state);
  const [showArchivedMemories, setShowArchivedMemories] = useState(false);
  const [showAddCmt, setShowAddCmt] = useState(false);
  const [editingCmtId, setEditingCmtId] = useState<string | null>(null);
  const [showAddMem, setShowAddMem] = useState(false);

  const [cmtTitle, setCmtTitle] = useState('');
  const [cmtDate, setCmtDate] = useState(state.activeDate);
  const [cmtStart, setCmtStart] = useState('15:30');
  const [cmtEnd, setCmtEnd] = useState('16:30');
  const [cmtCategory, setCmtCategory] = useState<CommitmentCategory>('trabalho');
  const [cmtPriority, setCmtPriority] = useState<CommitmentPriority>('alta');
  const [cmtError, setCmtError] = useState<string | null>(null);

  const [memContent, setMemContent] = useState('');
  const [memCategory, setMemCategory] = useState<MemoryCategory>('decisao');
  const [memScope, setMemScope] = useState<MemoryScope>('permanent');

  const todayCommitments = sortCommitmentsChronologically(
    state.commitments.filter((c) => c.date === state.activeDate),
  );
  const upcomingCommitments = sortCommitmentsChronologically(
    state.commitments.filter((c) => c.date > state.activeDate && c.status !== 'cancelado'),
  );
  const conflicts = detectScheduleConflicts(state.commitments, state.activeDate);
  const freeWindows = calculateFreeWindows(state.commitments, state.activeDate);
  const streakDays = calculateStreakDays(state.xpByDate, state.activeDate);
  const todayXp = state.xpByDate[state.activeDate] ?? 0;

  const lang = state.settings.language;
  const p2 = getPhase2Copy(lang);
  const activeFacts = getActiveOperationalFacts(state.operationalFacts, state.activeDate);
  const consolidatedLearnings = (state.cognitiveMap?.learnings ?? []).filter(
    (l) =>
      l.status === 'consolidated' ||
      l.status === 'revised' ||
      l.status === 'emerging_hypothesis',
  );
  const livingProfileSummary = state.cognitiveMap?.livingProfileSummary;

  const normalizedMemories = normalizeMemoriesForDate(state.memories, state.activeDate);
  const activeMemories = normalizedMemories.filter((m) => m.status === 'active');
  const archivedMemories = normalizedMemories.filter((m) => m.status !== 'active');
  const visibleMemories = showArchivedMemories ? normalizedMemories : activeMemories;
  const totalActiveKnowledgeCount =
    activeFacts.length + consolidatedLearnings.length + activeMemories.length;

  const monthPrefix = `${calYear}-${String(calMonthIdx + 1).padStart(2, '0')}`;
  const monthTitle = `${p2.monthsUpper[calMonthIdx]} ${calYear}`;
  const calendarCells = buildMonthGrid(calYear, calMonthIdx);

  const monthWorkoutsCount = state.validatedWorkoutDates.filter((d) =>
    d.startsWith(monthPrefix),
  ).length;
  const monthMealsCount = state.meals.filter((m) => m.date.startsWith(monthPrefix)).length;
  const monthDoneCommitments = state.commitments.filter(
    (c) => c.date.startsWith(monthPrefix) && c.status === 'concluido',
  ).length;

  const selectedDayWorkout = state.validatedWorkoutDates.includes(selectedDate);
  // CONTR-07 (auditoria sobre 7896d20): o motor registra desfechos PARCIAL e
  // INTERROMPIDO da missão de treino; a tela só distinguia validado × não
  // validado e apagava esses estados. O rótulo do dia lê a missão oficial.
  const selectedDayWorkoutMission = (state.dailyMissions ?? []).find(
    (m) => m.operationalDay === selectedDate && m.type === 'WORKOUT',
  );
  const selectedDayWorkoutLabel = selectedDayWorkout
    ? p2.journeyDayValidated
    : selectedDayWorkoutMission?.status === 'PARTIAL'
      ? p2.journeyDayPartial
      : selectedDayWorkoutMission?.status === 'INTERRUPTED'
        ? p2.journeyDayInterrupted
        : p2.journeyDayPending;
  const selectedDayMeals = state.meals.filter((m) => m.date === selectedDate);
  const selectedDayCommitments = sortCommitmentsChronologically(
    state.commitments.filter((c) => c.date === selectedDate),
  );
  const selectedDayXp = state.xpByDate[selectedDate] ?? 0;

  const handlePrevMonth = () => {
    if (calMonthIdx === 0) {
      setCalMonthIdx(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonthIdx((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calMonthIdx === 11) {
      setCalMonthIdx(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonthIdx((m) => m + 1);
    }
  };

  // FECHAMENTO (lacuna 3): editar compromisso existente no Percurso —
  // o mesmo formulário de criação, pré-preenchido; salvar é a autorização.
  const startEditCommitment = (item: Commitment) => {
    setEditingCmtId(item.id);
    setCmtTitle(item.title);
    setCmtDate(item.date);
    setCmtStart(item.startTime);
    setCmtEnd(item.endTime);
    setCmtCategory(item.category);
    setCmtPriority(item.priority);
    setCmtError(null);
    setShowAddCmt(true);
  };

  const handleSubmitCommitment = (e: React.FormEvent) => {
    e.preventDefault();
    setCmtError(null);
    const title = cmtTitle.trim();
    if (!title) {
      setCmtError(
        lang === 'it-IT'
          ? 'Inserisci il titolo.'
          : lang === 'en-US'
            ? 'Enter a title.'
            : 'Informe o título.',
      );
      return;
    }
    const startMin = parseTimeToMinutes(cmtStart);
    const endMin = parseTimeToMinutes(cmtEnd);
    if (startMin === null || endMin === null || endMin <= startMin) {
      setCmtError(
        lang === 'it-IT'
          ? 'La fine deve essere dopo l’inizio.'
          : lang === 'en-US'
            ? 'End time must be after start time.'
            : 'Término deve ser após o início.',
      );
      return;
    }

    if (editingCmtId) {
      onEditCommitment(editingCmtId, {
        title,
        date: cmtDate || state.activeDate,
        startTime: cmtStart,
        endTime: cmtEnd,
      });
      setEditingCmtId(null);
      setCmtTitle('');
      setCmtDate(state.activeDate);
      setShowAddCmt(false);
      return;
    }

    onAddCommitment({
      id: generateDeterministicId('cmt'),
      date: cmtDate || state.activeDate,
      startTime: cmtStart,
      endTime: cmtEnd,
      title,
      category: cmtCategory,
      priority: cmtPriority,
      status: 'pendente',
      source: 'manual',
    });

    setCmtTitle('');
    setCmtDate(state.activeDate);
    setShowAddCmt(false);
  };

  const handleSubmitMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const content = memContent.trim();
    if (!content) return;
    onAddMemory({
      id: generateDeterministicId('mem'),
      category: memCategory,
      scope: memScope,
      status: 'active',
      content,
      createdAt: new Date().toISOString(),
      expiresAt: memScope === 'temporary' ? shiftIsoDate(state.activeDate, 2) : undefined,
      pinned: memScope === 'permanent',
      source: 'manual',
    });
    setMemContent('');
    setMemScope('permanent');
    setShowAddMem(false);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden relative">
      {/* Compact Header + 3-Section Pill Switcher */}
      <div className="shrink-0 space-y-2">
        <div className="flex items-center justify-between px-1">
          <div>
            <h1 className="font-display text-lg font-extrabold tracking-tight text-[#0D2235] dark:text-white leading-none">
              {p2.journeyEyebrow}
            </h1>
            <p className="font-mono text-[10px] font-bold text-cyan-700 dark:text-cyan-400 mt-0.5 tabular-nums">
              {streakDays}
              {p2.streakDaysSuffix} · {todayXp} XP{' '}
              {lang === 'it-IT' ? 'oggi' : lang === 'en-US' ? 'today' : 'hoje'}
            </p>
          </div>

          {sectionTab === 'agenda' && (
            <button
              type="button"
              onClick={() => setShowAddCmt(true)}
              className="guto-cyan-cta rounded-full px-3 py-1.5 inline-flex items-center gap-1 text-[10.5px] font-extrabold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {p2.journeyAddCommitmentBtn}
            </button>
          )}
          {sectionTab === 'historico' && historyTab === 'memoria' && (
            <button
              type="button"
              onClick={() => setShowAddMem(true)}
              className="guto-cyan-cta rounded-full px-3 py-1.5 inline-flex items-center gap-1 text-[10.5px] font-extrabold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {p2.journeyTabMemory}
            </button>
          )}
        </div>

        <div className="guto-card rounded-full p-1 grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={() => setSectionTab('calendario')}
            className={`rounded-full py-1.5 inline-flex items-center justify-center gap-1 text-[10.5px] font-extrabold transition-all cursor-pointer ${
              sectionTab === 'calendario'
                ? 'guto-cyan-cta'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Calendar className="w-3 h-3" />
            {p2.journeyTabCalendar}
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('agenda')}
            className={`rounded-full py-1.5 inline-flex items-center justify-center gap-1 text-[10.5px] font-extrabold transition-all cursor-pointer ${
              sectionTab === 'agenda'
                ? 'guto-cyan-cta'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <CalendarClock className="w-3 h-3" />
            {p2.journeyTabCommitments}
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('historico')}
            className={`rounded-full py-1.5 inline-flex items-center justify-center gap-1 text-[10.5px] font-extrabold transition-all cursor-pointer ${
              sectionTab === 'historico'
                ? 'guto-cyan-cta'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <History className="w-3 h-3" />
            {p2.journeyTabMemory}
          </button>
        </div>
      </div>

      {/* SECTION 1: INTERACTIVE MONTHLY CALENDAR */}
      {sectionTab === 'calendario' && (
        <div className="flex-1 min-h-0 guto-card rounded-[20px] p-3 flex flex-col justify-between gap-1.5 overflow-hidden">
          {/* Month Navigation */}
          <div className="shrink-0 flex items-center justify-between">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              className="guto-orb-btn w-7 h-7 rounded-full flex items-center justify-center text-cyan-600 dark:text-cyan-400 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <p className="font-display text-xs font-extrabold uppercase tracking-[0.16em] text-[#0D2235] dark:text-white">
              {monthTitle}
            </p>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next month"
              className="guto-orb-btn w-7 h-7 rounded-full flex items-center justify-center text-cyan-600 dark:text-cyan-400 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="shrink-0 grid grid-cols-7 gap-1 text-center">
            {p2.weekdaysInitials.map((wd, idx) => (
              <span
                key={`${wd}-${idx}`}
                className="text-[9.5px] font-extrabold tracking-wider text-slate-400"
              >
                {wd}
              </span>
            ))}
          </div>

          {/* Compact Calendar Grid */}
          <div className="grid grid-cols-7 gap-0.5">
            {calendarCells.map((iso, idx) => {
              if (!iso) {
                return <div key={`empty-${idx}`} className="h-8" />;
              }
              const dayNum = Number(iso.slice(8, 10));
              const isToday = iso === state.activeDate;
              const isSelected = iso === selectedDate;
              const hasWorkout = state.validatedWorkoutDates.includes(iso);
              const hasDiet = state.meals.some((m) => m.date === iso);
              const hasCmt = state.commitments.some(
                (c) => c.date === iso && c.status !== 'cancelado',
              );

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDate(iso)}
                  className={`h-8 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'guto-dock-tile-active'
                      : isToday
                        ? 'bg-cyan-50 dark:bg-cyan-500/20 border border-cyan-300 dark:border-cyan-400/50 text-[#0D2235] dark:text-white'
                        : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70 text-[#0D2235] dark:text-slate-200'
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] font-bold tabular-nums leading-none ${
                      isSelected ? 'text-white' : ''
                    }`}
                  >
                    {dayNum}
                  </span>
                  <span className="flex items-center gap-0.5 h-1">
                    {hasWorkout && (
                      <span
                        className={`w-1 h-1 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-emerald-500'
                        }`}
                      />
                    )}
                    {hasDiet && (
                      <span
                        className={`w-1 h-1 rounded-full ${
                          isSelected ? 'bg-cyan-100' : 'bg-cyan-500'
                        }`}
                      />
                    )}
                    {hasCmt && (
                      <span
                        className={`w-1 h-1 rounded-full ${
                          isSelected ? 'bg-sky-200' : 'bg-indigo-500'
                        }`}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="shrink-0 flex items-center justify-center gap-3 text-[9.5px] font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {p2.hubKpiWorkout}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />
              {p2.hubKpiDiet}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
              {p2.hubKpiRoutine}
            </span>
          </div>

          {/* Selected Day Strip */}
          <div className="shrink-0 rounded-2xl bg-cyan-50/75 dark:bg-slate-900/65 border border-cyan-200/70 dark:border-cyan-500/25 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[11px] font-extrabold text-[#0D2235] dark:text-white">
                {p2.dayPrefix} {formatShortDate(selectedDate)}
                {selectedDate === state.activeDate
                  ? lang === 'it-IT'
                    ? ' (Oggi)'
                    : lang === 'en-US'
                      ? ' (Today)'
                      : ' (Hoje)'
                  : ''}
              </span>
              <span className="font-mono text-[10.5px] font-bold text-cyan-700 dark:text-cyan-300 tabular-nums">
                {selectedDayXp > 0 ? `+${selectedDayXp} XP` : '0 XP'}
              </span>
            </div>
            <p className="text-[10.5px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
              {`${selectedDayWorkoutLabel} · `}
              {selectedDayMeals.length} {lang === 'it-IT' ? 'pasti' : lang === 'en-US' ? 'meals' : 'refeições'} ·{' '}
              {selectedDayCommitments.length} {p2.hubKpiRoutine.toLowerCase()}
            </p>
          </div>

          {/* Compact Month Summary */}
          <div className="shrink-0 grid grid-cols-3 gap-1.5">
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 py-1.5 px-1 text-center">
              <p className="font-mono text-sm font-extrabold text-[#0D2235] dark:text-white tabular-nums leading-none">
                {monthWorkoutsCount}
              </p>
              <p className="text-[9px] font-bold uppercase text-slate-500 mt-0.5">
                {p2.hubKpiWorkout}
              </p>
            </div>
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 py-1.5 px-1 text-center">
              <p className="font-mono text-sm font-extrabold text-[#0D2235] dark:text-white tabular-nums leading-none">
                {monthMealsCount}
              </p>
              <p className="text-[9px] font-bold uppercase text-slate-500 mt-0.5">
                {lang === 'it-IT' ? 'Pasti' : lang === 'en-US' ? 'Meals' : 'Refeições'}
              </p>
            </div>
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 py-1.5 px-1 text-center">
              <p className="font-mono text-sm font-extrabold text-[#0D2235] dark:text-white tabular-nums leading-none">
                {monthDoneCommitments}
              </p>
              <p className="text-[9px] font-bold uppercase text-slate-500 mt-0.5">
                {p2.hubKpiRoutine} ok
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: AGENDA & COMMITMENTS */}
      {sectionTab === 'agenda' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          {conflicts.length > 0 && (
            <div className="shrink-0 rounded-2xl bg-amber-50/95 dark:bg-amber-950/40 border border-amber-300/80 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span className="leading-snug">
                <strong>
                  {lang === 'it-IT' ? 'Conflitto' : lang === 'en-US' ? 'Conflict' : 'Conflito'}{' '}
                  {conflicts[0].overlapStart}–{conflicts[0].overlapEnd}:
                </strong>{' '}
                {conflicts[0].commitmentATitle} × {conflicts[0].commitmentBTitle}
              </span>
            </div>
          )}

          {freeWindows.length > 0 && (
            <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase text-slate-500 shrink-0">
                <Clock className="w-3 h-3 text-cyan-600" />
                {lang === 'it-IT' ? 'Liberi:' : lang === 'en-US' ? 'Free:' : 'Livres:'}
              </span>
              {freeWindows.slice(0, 3).map((w) => (
                <span
                  key={`${w.startTime}-${w.endTime}`}
                  className="shrink-0 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-800 border border-cyan-200/70 dark:bg-cyan-500/15 dark:text-cyan-200 tabular-nums"
                >
                  {w.startTime}–{w.endTime}
                </span>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
            {state.proposals
              .filter((p) => p.status === 'pending')
              .map((proposal) => {
                const isFocusedProposal = focusedProposalId === proposal.id;
                return (
                  <div
                    key={proposal.id}
                    className={`rounded-2xl p-2.5 border-2 space-y-1.5 ${
                      isFocusedProposal
                        ? 'border-cyan-500 bg-cyan-50/90 dark:bg-cyan-950/50'
                        : 'border-cyan-300/80 dark:border-cyan-500/40 guto-card'
                    }`}
                  >
                    <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400">
                      {p2.hubPendingProposals}
                    </p>
                    <p className="text-xs font-extrabold text-[#0D2235] dark:text-white">
                      {proposal.title}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {proposal.summary}
                    </p>
                    {onConfirmProposal && onRejectProposal && (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onConfirmProposal(proposal.id)}
                          className="flex-1 guto-cyan-cta rounded-full py-1 px-2.5 text-[10.5px] font-extrabold uppercase cursor-pointer"
                        >
                          {p2.hubConfirmBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectProposal(proposal.id)}
                          className="flex-1 guto-cyan-outline rounded-full py-1 px-2.5 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          {p2.hubRejectBtn}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            {todayCommitments.length === 0 && upcomingCommitments.length === 0 && (
              <p className="text-xs text-slate-500 p-2">{p2.journeyNoCommitments}</p>
            )}
            {todayCommitments.map((item) => {
              const done = item.status === 'concluido';
              const isFocused = focusedCommitmentId === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2 border transition-colors ${
                    isFocused
                      ? 'bg-cyan-50/90 dark:bg-cyan-950/50 border-cyan-500 ring-1 ring-cyan-400/60'
                      : done
                        ? 'bg-cyan-50/55 dark:bg-cyan-950/30 border-cyan-200/70'
                        : 'guto-card'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleCommitment(item.id)}
                      aria-label={`Toggle ${item.title}`}
                      className="mt-0.5 text-cyan-600 dark:text-cyan-400 cursor-pointer shrink-0"
                    >
                      {done ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-bold leading-snug truncate ${
                          done ? 'line-through text-slate-400' : 'text-[#0D2235] dark:text-white'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {lang === 'it-IT' ? 'Oggi' : lang === 'en-US' ? 'Today' : 'Hoje'} ·{' '}
                        {item.startTime}–{item.endTime} · {item.category}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {item.status === 'pendente' && (
                      <button
                        type="button"
                        onClick={() => startEditCommitment(item)}
                        aria-label={`Edit ${item.title}`}
                        className="text-slate-400 hover:text-cyan-600 p-1 cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteCommitment(item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}

            {upcomingCommitments.length > 0 && (
              <div className="pt-1.5 space-y-1.5">
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400 px-1">
                  {lang === 'it-IT'
                    ? 'PROSSIMI GIORNI'
                    : lang === 'en-US'
                      ? 'UPCOMING DAYS'
                      : 'PRÓXIMOS DIAS'}
                </p>
                {upcomingCommitments.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2 border bg-cyan-50/45 dark:bg-cyan-950/25 border-cyan-200/70"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0D2235] dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="font-mono text-[10px] text-cyan-800 dark:text-cyan-300 tabular-nums">
                        {formatShortDate(item.date)} · {item.startTime}–{item.endTime} ·{' '}
                        {item.category}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {item.status === 'pendente' && (
                        <button
                          type="button"
                          onClick={() => startEditCommitment(item)}
                          aria-label={`Edit ${item.title}`}
                          className="text-slate-400 hover:text-cyan-600 p-1 cursor-pointer shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteCommitment(item.id)}
                        aria-label={`Remove ${item.title}`}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: DECISIONS & UNIFIED MEMORY */}
      {sectionTab === 'historico' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <div className="inline-flex rounded-full bg-slate-100/90 dark:bg-slate-800/90 p-0.5">
              <button
                type="button"
                onClick={() => setHistoryTab('decisoes')}
                className={`px-3 py-1 rounded-full text-[10.5px] font-extrabold transition-colors cursor-pointer ${
                  historyTab === 'decisoes'
                    ? 'guto-cyan-cta'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {lang === 'it-IT' ? 'Storia' : lang === 'en-US' ? 'History' : 'História'} (
                {materialEvents.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('memoria')}
                className={`px-3 py-1 rounded-full text-[10.5px] font-extrabold transition-colors cursor-pointer ${
                  historyTab === 'memoria'
                    ? 'guto-cyan-cta'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {p2.journeyTabMemory} ({totalActiveKnowledgeCount})
              </button>
            </div>

            {historyTab === 'memoria' && archivedMemories.length > 0 && (
              <button
                type="button"
                onClick={() => setShowArchivedMemories((prev) => !prev)}
                className="text-[10px] font-bold text-cyan-700 dark:text-cyan-400 cursor-pointer"
              >
                {showArchivedMemories
                  ? lang === 'it-IT'
                    ? 'Solo attive'
                    : lang === 'en-US'
                      ? 'Active only'
                      : 'Só ativas'
                  : `+ ${p2.journeyArchiveLabel} (${archivedMemories.length})`}
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
            {historyTab === 'decisoes' ? (
              materialEvents.length === 0 ? (
                <p className="text-xs text-slate-500 p-2">{p2.journeyNoAudit}</p>
              ) : (
                materialEvents.map((event) => (
                  <div
                    key={event.id}
                    className="flex items-start justify-between gap-2 guto-card rounded-2xl px-3 py-2"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-cyan-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-400">
                          {MATERIAL_KIND_LABELS[event.kind]?.[lang === 'it-IT' ? 'it' : lang === 'en-US' ? 'en' : 'pt'] ?? event.kind}
                        </p>
                        <p className="text-[11.5px] font-medium text-[#0D2235] dark:text-slate-100 leading-snug">
                          {event.title}
                        </p>
                        {event.detail ? (
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug">
                            {event.detail}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[9.5px] font-bold text-slate-500 dark:text-slate-400">
                      {event.date}
                    </span>
                  </div>
                ))
              )
            ) : (
              <>
                {livingProfileSummary && (
                  <div className="rounded-2xl bg-cyan-50/75 dark:bg-cyan-950/35 border border-cyan-200/80 dark:border-cyan-500/30 px-3 py-2 text-[11.5px] text-[#0D2235] dark:text-cyan-100 leading-snug">
                    {livingProfileSummary}
                  </div>
                )}

                {activeFacts.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400 px-1">
                      {p2.journeyActiveFactsTitle} ({activeFacts.length})
                    </p>
                    {activeFacts.map((fact) => (
                      <div
                        key={fact.id}
                        className="flex items-start gap-2 rounded-2xl border guto-card px-3 py-2"
                      >
                        <Brain className="w-3.5 h-3.5 text-cyan-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="font-mono text-[9px] font-bold uppercase text-cyan-700 dark:text-cyan-400">
                            {fact.factType}
                          </span>
                          <p className="text-[11.5px] text-[#0D2235] dark:text-slate-100 leading-snug mt-0.5">
                            {fact.summary || fact.canonicalKey}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {consolidatedLearnings.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400 px-1">
                      {p2.journeyCognitiveLearningsTitle} ({consolidatedLearnings.length})
                    </p>
                    {consolidatedLearnings.slice(0, 8).map((learning) => (
                      <div
                        key={learning.id}
                        className="flex items-start gap-2 rounded-2xl border guto-card px-3 py-2"
                      >
                        <Brain className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[9px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
                              {learning.domain}
                            </span>
                            <span className="text-[9px] font-mono text-slate-400">
                              {learning.status}
                            </span>
                          </div>
                          <p className="text-[11.5px] text-[#0D2235] dark:text-slate-100 leading-snug mt-0.5">
                            {learning.statement}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {visibleMemories.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400 px-1">
                      {p2.journeyManualMemoriesTitle} ({visibleMemories.length})
                    </p>
                    {visibleMemories.map((mem) => {
                      const inactive = mem.status !== 'active';
                      return (
                        <div
                          key={mem.id}
                          className={`flex items-start justify-between gap-2 rounded-2xl border px-3 py-2 ${
                            inactive
                              ? 'bg-slate-100/70 dark:bg-slate-900/35 border-slate-200/60 opacity-70'
                              : 'guto-card'
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <Brain className="w-3.5 h-3.5 text-cyan-600 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[9.5px] font-bold uppercase text-cyan-700 dark:text-cyan-400">
                                  {mem.category}
                                </span>
                                <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 text-slate-500">
                                  {mem.scope === 'temporary'
                                    ? lang === 'it-IT'
                                      ? 'Temporanea'
                                      : lang === 'en-US'
                                        ? 'Temporary'
                                        : 'Temporária'
                                    : lang === 'it-IT'
                                      ? 'Permanente'
                                      : lang === 'en-US'
                                        ? 'Permanent'
                                        : 'Permanente'}
                                </span>
                              </div>
                              <p className="text-[11.5px] text-[#0D2235] dark:text-slate-100 leading-snug mt-0.5">
                                {mem.content}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinMemory(mem.id)}
                              aria-label={p2.journeyPinLabel}
                              className={`p-1 cursor-pointer ${
                                mem.pinned ? 'text-cyan-600' : 'text-slate-400'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMemory(mem.id)}
                              aria-label="Delete"
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {totalActiveKnowledgeCount === 0 && (
                  <p className="text-xs text-slate-500 p-2">{p2.journeyNoMemories}</p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* In-Chamber Sheet: Add Commitment */}
      {showAddCmt && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col justify-between border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.1em] text-[#0D2235] dark:text-white">
              {p2.journeyCommitmentsTitle}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddCmt(false)}
              aria-label="Close"
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitCommitment} className="space-y-3 my-auto">
            <input
              type="text"
              value={cmtTitle}
              onChange={(e) => setCmtTitle(e.target.value)}
              placeholder={p2.journeyAddCommitmentPlaceholder}
              required
              className="w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs text-[#0D2235] dark:text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {lang === 'it-IT' ? 'Data' : lang === 'en-US' ? 'Date' : 'Data'}
                <input
                  type="date"
                  value={cmtDate}
                  onChange={(e) => setCmtDate(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2 py-1.5 font-mono text-[11px] text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {lang === 'it-IT' ? 'Inizio' : lang === 'en-US' ? 'Start' : 'Início'}
                <input
                  type="time"
                  value={cmtStart}
                  onChange={(e) => setCmtStart(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2 py-1.5 font-mono text-[11px] text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                {lang === 'it-IT' ? 'Fine' : lang === 'en-US' ? 'End' : 'Término'}
                <input
                  type="time"
                  value={cmtEnd}
                  onChange={(e) => setCmtEnd(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2 py-1.5 font-mono text-[11px] text-[#0D2235] dark:text-white"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={cmtCategory}
                onChange={(e) => setCmtCategory(e.target.value as CommitmentCategory)}
                className="rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                <option value="trabalho">{p2.journeyCategoryLabels.trabalho}</option>
                <option value="viagem">
                  {lang === 'it-IT' ? 'Viaggio' : lang === 'en-US' ? 'Travel' : 'Viagem'}
                </option>
                <option value="saude">{p2.journeyCategoryLabels.saude}</option>
                <option value="pessoal">{p2.journeyCategoryLabels.pessoal}</option>
                <option value="estudo">
                  {lang === 'it-IT' ? 'Studio' : lang === 'en-US' ? 'Study' : 'Estudo'}
                </option>
              </select>
              <select
                value={cmtPriority}
                onChange={(e) => setCmtPriority(e.target.value as CommitmentPriority)}
                className="rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                <option value="alta">
                  {lang === 'it-IT' ? 'Alta' : lang === 'en-US' ? 'High' : 'Prioridade Alta'}
                </option>
                <option value="media">
                  {lang === 'it-IT' ? 'Media' : lang === 'en-US' ? 'Medium' : 'Prioridade Média'}
                </option>
                <option value="baixa">
                  {lang === 'it-IT' ? 'Bassa' : lang === 'en-US' ? 'Low' : 'Prioridade Baixa'}
                </option>
              </select>
            </div>
            {cmtError && <p className="text-xs text-rose-600">{cmtError}</p>}
            <button
              type="submit"
              className="w-full guto-cyan-cta py-3 rounded-full text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
            >
              {p2.journeyAddCommitmentBtn}
            </button>
          </form>
          <span />
        </div>
      )}

      {/* In-Chamber Sheet: Add Memory */}
      {showAddMem && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col justify-between border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.1em] text-[#0D2235] dark:text-white">
              {p2.journeyMemoryTitle}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddMem(false)}
              aria-label="Close"
              className="guto-orb-btn w-8 h-8 rounded-full flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitMemory} className="space-y-3 my-auto">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={memCategory}
                onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
                className="rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                <option value="decisao">
                  {lang === 'it-IT' ? 'Decisione' : lang === 'en-US' ? 'Decision' : 'Decisão'}
                </option>
                <option value="preferencia">
                  {lang === 'it-IT' ? 'Preferenza' : lang === 'en-US' ? 'Preference' : 'Preferência'}
                </option>
                <option value="restricao">
                  {lang === 'it-IT' ? 'Restrizione' : lang === 'en-US' ? 'Restriction' : 'Restrição'}
                </option>
                <option value="limitacao">
                  {lang === 'it-IT' ? 'Limitazione fisica' : lang === 'en-US' ? 'Physical limit' : 'Limitação física'}
                </option>
                <option value="ambiente">
                  {lang === 'it-IT' ? 'Ambiente' : lang === 'en-US' ? 'Environment' : 'Ambiente'}
                </option>
                <option value="objetivo">
                  {lang === 'it-IT' ? 'Obiettivo' : lang === 'en-US' ? 'Goal' : 'Objetivo'}
                </option>
                <option value="rotina">
                  {lang === 'it-IT' ? 'Routine' : lang === 'en-US' ? 'Routine' : 'Rotina'}
                </option>
              </select>
              <select
                value={memScope}
                onChange={(e) => setMemScope(e.target.value as MemoryScope)}
                className="rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                <option value="permanent">
                  {lang === 'it-IT' ? 'Permanente' : lang === 'en-US' ? 'Permanent' : 'Permanente'}
                </option>
                <option value="temporary">
                  {lang === 'it-IT'
                    ? 'Temporanea (2 giorni)'
                    : lang === 'en-US'
                      ? 'Temporary (2 days)'
                      : 'Temporária (2 dias)'}
                </option>
              </select>
            </div>
            <input
              type="text"
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              placeholder={p2.journeyMemoryPlaceholder}
              required
              className="w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-3 py-2.5 text-xs text-[#0D2235] dark:text-white"
            />
            <button
              type="submit"
              className="w-full guto-cyan-cta py-3 rounded-full text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
            >
              {p2.journeyMemoryAddBtn}
            </button>
          </form>
          <span />
        </div>
      )}
    </div>
  );
}
