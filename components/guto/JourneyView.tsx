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
} from '@/lib/guto-engine';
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
  onAddCommitment: (commitment: Commitment) => void;
  onToggleCommitment: (commitmentId: string) => void;
  onDeleteCommitment: (commitmentId: string) => void;
  onAddMemory: (memory: MemoryEntry) => void;
  onTogglePinMemory: (memoryId: string) => void;
  onDeleteMemory: (memoryId: string) => void;
}

const MONTH_NAMES_PT = [
  'JAN',
  'FEV',
  'MAR',
  'ABR',
  'MAI',
  'JUN',
  'JUL',
  'AGO',
  'SET',
  'OUT',
  'NOV',
  'DEZ',
] as const;

const WEEKDAYS_PT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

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
  onAddCommitment,
  onToggleCommitment,
  onDeleteCommitment,
  onAddMemory,
  onTogglePinMemory,
  onDeleteMemory,
}: JourneyViewProps) {
  const [initYear, initMonth] = state.activeDate.split('-').map(Number);
  const [calYear, setCalYear] = useState(initYear || 2026);
  const [calMonthIdx, setCalMonthIdx] = useState(Math.max(0, Math.min(11, (initMonth || 1) - 1)));
  const [selectedDate, setSelectedDate] = useState(state.activeDate);

  const [sectionTab, setSectionTab] = useState<'calendario' | 'agenda' | 'historico'>('calendario');
  const [historyTab, setHistoryTab] = useState<'decisoes' | 'memoria'>('decisoes');
  const [showArchivedMemories, setShowArchivedMemories] = useState(false);
  const [showAddCmt, setShowAddCmt] = useState(false);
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

  const normalizedMemories = normalizeMemoriesForDate(state.memories, state.activeDate);
  const activeMemories = normalizedMemories.filter((m) => m.status === 'active');
  const archivedMemories = normalizedMemories.filter((m) => m.status !== 'active');
  const visibleMemories = showArchivedMemories ? normalizedMemories : activeMemories;

  const monthPrefix = `${calYear}-${String(calMonthIdx + 1).padStart(2, '0')}`;
  const monthTitle = `${MONTH_NAMES_PT[calMonthIdx]} ${calYear}`;
  const calendarCells = buildMonthGrid(calYear, calMonthIdx);

  const monthWorkoutsCount = state.validatedWorkoutDates.filter((d) =>
    d.startsWith(monthPrefix),
  ).length;
  const monthMealsCount = state.meals.filter((m) => m.date.startsWith(monthPrefix)).length;
  const monthDoneCommitments = state.commitments.filter(
    (c) => c.date.startsWith(monthPrefix) && c.status === 'concluido',
  ).length;

  const selectedDayWorkout = state.validatedWorkoutDates.includes(selectedDate);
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

  const handleSubmitCommitment = (e: React.FormEvent) => {
    e.preventDefault();
    setCmtError(null);
    const title = cmtTitle.trim();
    if (!title) {
      setCmtError('Informe o título.');
      return;
    }
    const startMin = parseTimeToMinutes(cmtStart);
    const endMin = parseTimeToMinutes(cmtEnd);
    if (startMin === null || endMin === null || endMin <= startMin) {
      setCmtError('Término deve ser após o início.');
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
              PERCURSO
            </h1>
            <p className="font-mono text-[10px] font-bold text-cyan-700 dark:text-cyan-400 mt-0.5 tabular-nums">
              {streakDays}d sequência · {todayXp} XP hoje
            </p>
          </div>

          {sectionTab === 'agenda' && (
            <button
              type="button"
              onClick={() => setShowAddCmt(true)}
              className="guto-cyan-cta rounded-full px-3 py-1.5 inline-flex items-center gap-1 text-[10.5px] font-extrabold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo
            </button>
          )}
          {sectionTab === 'historico' && historyTab === 'memoria' && (
            <button
              type="button"
              onClick={() => setShowAddMem(true)}
              className="guto-cyan-cta rounded-full px-3 py-1.5 inline-flex items-center gap-1 text-[10.5px] font-extrabold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Memória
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
            Calendário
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
            Agenda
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
            Histórico
          </button>
        </div>
      </div>

      {/* SECTION 1: INTERACTIVE MONTHLY CALENDAR (100% fits in one screen!) */}
      {sectionTab === 'calendario' && (
        <div className="flex-1 min-h-0 guto-card rounded-[20px] p-3 flex flex-col justify-between gap-1.5 overflow-hidden">
          {/* Month Navigation */}
          <div className="shrink-0 flex items-center justify-between">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Mês anterior"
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
              aria-label="Próximo mês"
              className="guto-orb-btn w-7 h-7 rounded-full flex items-center justify-center text-cyan-600 dark:text-cyan-400 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="shrink-0 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS_PT.map((wd, idx) => (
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
              Treino
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />
              Dieta
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
              Agenda
            </span>
          </div>

          {/* Selected Day Strip */}
          <div className="shrink-0 rounded-2xl bg-cyan-50/75 dark:bg-slate-900/65 border border-cyan-200/70 dark:border-cyan-500/25 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[11px] font-extrabold text-[#0D2235] dark:text-white">
                Dia {formatShortDate(selectedDate)}
                {selectedDate === state.activeDate ? ' (Hoje)' : ''}
              </span>
              <span className="font-mono text-[10.5px] font-bold text-cyan-700 dark:text-cyan-300 tabular-nums">
                {selectedDayXp > 0 ? `+${selectedDayXp} XP` : '0 XP'}
              </span>
            </div>
            <p className="text-[10.5px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
              {selectedDayWorkout ? 'Treino validado · ' : 'Treino pendente · '}
              {selectedDayMeals.length} refeições · {selectedDayCommitments.length} agenda
            </p>
          </div>

          {/* Compact Month Summary */}
          <div className="shrink-0 grid grid-cols-3 gap-1.5">
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 py-1.5 px-1 text-center">
              <p className="font-mono text-sm font-extrabold text-[#0D2235] dark:text-white tabular-nums leading-none">
                {monthWorkoutsCount}
              </p>
              <p className="text-[9px] font-bold uppercase text-slate-500 mt-0.5">Treinos</p>
            </div>
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 py-1.5 px-1 text-center">
              <p className="font-mono text-sm font-extrabold text-[#0D2235] dark:text-white tabular-nums leading-none">
                {monthMealsCount}
              </p>
              <p className="text-[9px] font-bold uppercase text-slate-500 mt-0.5">Refeições</p>
            </div>
            <div className="rounded-xl bg-white/85 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 py-1.5 px-1 text-center">
              <p className="font-mono text-sm font-extrabold text-[#0D2235] dark:text-white tabular-nums leading-none">
                {monthDoneCommitments}
              </p>
              <p className="text-[9px] font-bold uppercase text-slate-500 mt-0.5">Agenda ok</p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: AGENDA & COMPROMISSOS */}
      {sectionTab === 'agenda' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          {conflicts.length > 0 && (
            <div className="shrink-0 rounded-2xl bg-amber-50/95 dark:bg-amber-950/40 border border-amber-300/80 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span className="leading-snug">
                <strong>Conflito {conflicts[0].overlapStart}–{conflicts[0].overlapEnd}:</strong>{' '}
                {conflicts[0].commitmentATitle} × {conflicts[0].commitmentBTitle}
              </span>
            </div>
          )}

          {freeWindows.length > 0 && (
            <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase text-slate-500 shrink-0">
                <Clock className="w-3 h-3 text-cyan-600" />
                Livres:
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
            {todayCommitments.map((item) => {
              const done = item.status === 'concluido';
              return (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2 border transition-colors ${
                    done
                      ? 'bg-cyan-50/55 dark:bg-cyan-950/30 border-cyan-200/70'
                      : 'guto-card'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleCommitment(item.id)}
                      aria-label={`Alternar status de ${item.title}`}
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
                        Hoje · {item.startTime}–{item.endTime} · {item.category}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteCommitment(item.id)}
                    aria-label={`Remover ${item.title}`}
                    className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

            {upcomingCommitments.length > 0 && (
              <div className="pt-1.5 space-y-1.5">
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-400 px-1">
                  PRÓXIMOS DIAS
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
                    <button
                      type="button"
                      onClick={() => onDeleteCommitment(item.id)}
                      aria-label={`Remover ${item.title}`}
                      className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: HISTÓRICO & MEMÓRIA */}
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
                Decisões ({state.decisionLog.length})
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
                Memória ({activeMemories.length})
              </button>
            </div>

            {historyTab === 'memoria' && archivedMemories.length > 0 && (
              <button
                type="button"
                onClick={() => setShowArchivedMemories((prev) => !prev)}
                className="text-[10px] font-bold text-cyan-700 dark:text-cyan-400 cursor-pointer"
              >
                {showArchivedMemories ? 'Só ativas' : `+ Arquivadas (${archivedMemories.length})`}
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
            {historyTab === 'decisoes' ? (
              state.decisionLog.length === 0 ? (
                <p className="text-xs text-slate-500 p-2">
                  Nenhuma decisão registrada ainda. Cada ação real da Dupla aparece aqui.
                </p>
              ) : (
                state.decisionLog.slice(0, 15).map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="flex items-start justify-between gap-2 guto-card rounded-2xl px-3 py-2"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-cyan-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-400">
                          {entry.humanLabel}
                        </p>
                        <p className="text-[11.5px] font-medium text-[#0D2235] dark:text-slate-100 leading-snug">
                          {entry.summary}
                        </p>
                      </div>
                    </div>
                    {entry.xpAwarded ? (
                      <span className="shrink-0 font-mono text-[9.5px] font-bold text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded-full">
                        +{entry.xpAwarded}
                      </span>
                    ) : null}
                  </div>
                ))
              )
            ) : (
              visibleMemories.map((mem) => {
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
                            {mem.scope === 'temporary' ? 'Temporária' : 'Permanente'}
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
                        aria-label={`Fixar memória`}
                        className={`p-1 cursor-pointer ${
                          mem.pinned ? 'text-cyan-600' : 'text-slate-400'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(mem.id)}
                        aria-label={`Excluir memória`}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* In-Chamber Sheet: Add Commitment */}
      {showAddCmt && (
        <div className="absolute inset-0 z-20 rounded-[20px] bg-[#f4f9fd]/98 dark:bg-[#09172b]/98 backdrop-blur-xl p-4 flex flex-col justify-between border border-cyan-200/80 dark:border-cyan-500/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.1em] text-[#0D2235] dark:text-white">
              Novo Compromisso
            </h2>
            <button
              type="button"
              onClick={() => setShowAddCmt(false)}
              aria-label="Fechar novo compromisso"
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
              placeholder="Título do compromisso"
              required
              className="w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 dark:border-slate-700 px-3 py-2 text-xs text-[#0D2235] dark:text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                Data
                <input
                  type="date"
                  value={cmtDate}
                  onChange={(e) => setCmtDate(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2 py-1.5 font-mono text-[11px] text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                Início
                <input
                  type="time"
                  value={cmtStart}
                  onChange={(e) => setCmtStart(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2 py-1.5 font-mono text-[11px] text-[#0D2235] dark:text-white"
                />
              </label>
              <label className="text-[9.5px] font-bold uppercase text-slate-500">
                Término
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
                <option value="trabalho">Trabalho</option>
                <option value="viagem">Viagem</option>
                <option value="saude">Saúde</option>
                <option value="pessoal">Pessoal</option>
                <option value="estudo">Estudo</option>
              </select>
              <select
                value={cmtPriority}
                onChange={(e) => setCmtPriority(e.target.value as CommitmentPriority)}
                className="rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                <option value="alta">Prioridade Alta</option>
                <option value="media">Prioridade Média</option>
                <option value="baixa">Prioridade Baixa</option>
              </select>
            </div>
            {cmtError && <p className="text-xs text-rose-600">{cmtError}</p>}
            <button
              type="submit"
              className="w-full guto-cyan-cta py-3 rounded-full text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
            >
              Adicionar à Agenda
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
              Nova Memória da Dupla
            </h2>
            <button
              type="button"
              onClick={() => setShowAddMem(false)}
              aria-label="Fechar nova memória"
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
                <option value="decisao">Decisão</option>
                <option value="preferencia">Preferência</option>
                <option value="restricao">Restrição</option>
                <option value="limitacao">Limitação física</option>
                <option value="ambiente">Ambiente</option>
                <option value="objetivo">Objetivo</option>
                <option value="rotina">Rotina</option>
              </select>
              <select
                value={memScope}
                onChange={(e) => setMemScope(e.target.value as MemoryScope)}
                className="rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-2.5 py-2 text-xs text-[#0D2235] dark:text-white"
              >
                <option value="permanent">Permanente</option>
                <option value="temporary">Temporária (2 dias)</option>
              </select>
            </div>
            <input
              type="text"
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              placeholder="Ex: Evitar cafeína após 16h"
              required
              className="w-full rounded-xl bg-white dark:bg-slate-800 border border-cyan-200 px-3 py-2.5 text-xs text-[#0D2235] dark:text-white"
            />
            <button
              type="submit"
              className="w-full guto-cyan-cta py-3 rounded-full text-xs font-extrabold uppercase tracking-[0.12em] cursor-pointer"
            >
              Salvar Memória
            </button>
          </form>
          <span />
        </div>
      )}
    </div>
  );
}
