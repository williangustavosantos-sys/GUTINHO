'use client';

import type { CoachStudentSafeView } from '@/lib/guto-studio';
import type { AppLanguage } from '@/lib/guto-types';

const WEEKDAYS_BY_LANG: Record<AppLanguage, string[]> = {
  'pt-BR': ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'],
  'it-IT': ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'],
  'en-US': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

/**
 * A4 — Agenda mensal do aluno no Estúdio: dias de treino (plano + histórico)
 * e compromissos do Percurso, no mês da data ativa. Somente leitura.
 */
export default function MonthAgenda(props: {
  agenda: CoachStudentSafeView['monthAgenda'];
  activeDate: string;
  language?: AppLanguage;
}) {
  const { agenda, activeDate } = props;
  const language = props.language ?? 'pt-BR';
  const WEEKDAYS = WEEKDAYS_BY_LANG[language];
  const first = agenda.days[0];
  if (!first) return null;
  const firstDow = new Date(`${first.date}T12:00:00`).getDay(); // 0=Dom
  const leading = (firstDow + 6) % 7; // grade começa na segunda
  const monthLabel = new Date(`${first.date}T12:00:00`).toLocaleDateString(language, {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="guto-card rounded-2xl p-3 space-y-2">
      <p className="text-[10px] font-extrabold uppercase text-slate-500">
        {language === 'it-IT' ? 'Agenda mensile' : language === 'en-US' ? 'Monthly agenda' : 'Agenda mensal'} — {monthLabel}
      </p>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: leading }).map((_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {agenda.days.map((day) => {
          const isToday = day.date === activeDate;
          return (
            <div
              key={day.date}
              className={`min-h-14 rounded-lg border p-1 text-left align-top ${
                isToday
                  ? 'border-cyan-500 bg-cyan-50 dark:bg-slate-800'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <p className={`text-[10px] font-extrabold ${isToday ? 'text-cyan-700' : ''}`}>
                {Number(day.date.slice(8, 10))}
              </p>
              {day.workoutStatus ? (
                <p className="truncate text-[9.5px] font-semibold text-emerald-600">
                  ✓ {day.workoutTitle ?? (language === 'it-IT' ? 'Allenamento' : language === 'en-US' ? 'Workout' : 'Treino')}
                </p>
              ) : day.isPlanTrainingDay ? (
                <p className="truncate text-[9.5px] font-semibold text-slate-500">
                  🏋 {day.workoutTitle ?? (language === 'it-IT' ? 'Allenamento' : language === 'en-US' ? 'Workout' : 'Treino')}
                </p>
              ) : null}
              {day.commitments.map((c, i) => (
                <p key={i} className="truncate text-[9.5px] text-violet-600" title={c.title}>
                  {c.startTime} {c.title}
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
