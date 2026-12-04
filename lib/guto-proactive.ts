import { shiftIsoDate } from './guto-seed';
import {
  detectScheduleConflicts,
  getActiveMemories,
  getMemoriesNeedingFollowUp,
} from './guto-engine';
import { normalizeText, scanSessionBiomechanicalRisks } from './guto-training-kb';
import type { GutoState } from './guto-types';
import type { LocalWeatherSnapshot } from './guto-weather';

export interface ProactiveTriggerSignal {
  key: string;
  kind:
    | 'upcoming_travel'
    | 'trip_return_followup'
    | 'severe_weather'
    | 'schedule_conflict'
    | 'injury_vs_workout'
    | 'memory_followup';
  headline: string;
  detail: string;
  severity: 'alta' | 'media';
}

export interface DeterministicProactiveScan {
  shouldInvokeAi: boolean;
  triggers: ProactiveTriggerSignal[];
  silenceReason: string;
}

/**
 * Estágio 1 da Proatividade (100% determinístico · 0 chamadas de IA · custo zero).
 * Chaves incluem data+horário do evento para que reagendamentos ou novos dias
 * sejam reavaliados automaticamente, e persistem no estado do servidor entre restarts.
 */
export function scanDeterministicProactiveTriggers(
  state: GutoState,
  options?: { weather?: LocalWeatherSnapshot | null },
): DeterministicProactiveScan {
  const handled = new Set(state.proactive.handledTriggerKeys);
  const triggers: ProactiveTriggerSignal[] = [];

  // 1. Viagens confirmadas nos próximos 2 dias (0 a 48h) — inclui data+hora para reavaliar se reagendada
  const tomorrow = shiftIsoDate(state.activeDate, 1);
  const inTwoDays = shiftIsoDate(state.activeDate, 2);
  const upcomingTrips = state.commitments.filter(
    (c) =>
      c.status === 'pendente' &&
      c.date >= state.activeDate &&
      c.date <= inTwoDays &&
      (c.category === 'viagem' || normalizeText(c.title).includes('viagem')),
  );

  for (const trip of upcomingTrips) {
    const key = `travel:${trip.id}:${trip.date}:${trip.startTime}-${trip.endTime}`;
    if (!handled.has(key)) {
      const timing =
        trip.date === state.activeDate
          ? 'hoje'
          : trip.date === tomorrow
            ? 'amanhã'
            : `em ${trip.date}`;
      triggers.push({
        key,
        kind: 'upcoming_travel',
        headline: `Viagem próxima (${timing}): ${trip.title}`,
        detail: `Confirmada no Percurso em ${trip.date} (${trip.startTime}–${trip.endTime}). Avalie se vale oferecer treino adaptado ou proteção de XP.`,
        severity: 'alta',
      });
    }
  }

  // 2. Viagens cuja data prevista já passou e ainda estão em aberto (acompanhamento de retorno)
  const overdueTrips = state.commitments.filter(
    (c) =>
      c.status === 'pendente' &&
      c.date < state.activeDate &&
      (c.category === 'viagem' || normalizeText(c.title).includes('viagem')),
  );

  for (const trip of overdueTrips) {
    const key = `trip-return:${trip.id}:${state.activeDate}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'trip_return_followup',
        headline: `Retorno de viagem previsto (${trip.title})`,
        detail: `A viagem "${trip.title}" estava registrada para ${trip.date} e segue aberta no Percurso. Pergunte se já retornaram ou se foi estendida.`,
        severity: 'media',
      });
    }
  }

  // 3. Clima severo real na cidade calibrada enquanto a Missão de hoje ainda está pendente
  const weather = options?.weather;
  if (
    weather?.available &&
    weather.isHazardous &&
    state.workout.status !== 'concluido' &&
    !state.xpProtection.active
  ) {
    const key = `weather:${state.activeDate}:${weather.city.toLowerCase()}:${weather.weatherCode ?? 'severe'}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'severe_weather',
        headline: `Clima severo em ${weather.city}: ${weather.conditionLabel ?? 'alerta'}`,
        detail: `Open-Meteo: ${weather.hazardSummary ?? weather.conditionLabel} (${weather.temperatureC ?? '?'}°C, chuva ${weather.precipitationMmToday ?? 0} mm, vento ${weather.windKmh ?? 0} km/h). Treino "${state.workout.title}" ainda pendente.`,
        severity: 'alta',
      });
    }
  }

  // 4. Limitação física ativa colidindo com QUALQUER exercício pendente na sessão de hoje
  const activeLimitations = getActiveMemories(state, { category: 'limitacao' });
  if (state.workout.status !== 'concluido' && activeLimitations.length > 0) {
    const risks = scanSessionBiomechanicalRisks(
      state.workout.exercises,
      activeLimitations.map((m) => m.content),
    );
    if (risks.length > 0) {
      const key = `injury-workout:${state.activeDate}:${risks.map((r) => r.exerciseId).join(',')}`;
      if (!handled.has(key)) {
        triggers.push({
          key,
          kind: 'injury_vs_workout',
          headline: `Limitação ativa colide com ${risks.map((r) => r.exerciseName).join(', ')}`,
          detail: risks.map((r) => r.reason).join(' '),
          severity: 'alta',
        });
      }
    }
  }

  // 5. Ciclo de vida da memória: limitações que passaram da janela inicial precisam de follow-up real
  const followUpMems = getMemoriesNeedingFollowUp(state);
  for (const mem of followUpMems) {
    const key = `mem-followup:${mem.id}:${state.activeDate}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'memory_followup',
        headline: `Acompanhamento de limitação: ${mem.content}`,
        detail: `Limitação registrada em ${mem.createdAt.slice(0, 10)} atingiu data de reavaliação. Pergunte naturalmente se já melhorou antes de encerrar.`,
        severity: 'media',
      });
    }
  }

  // 6. Conflitos reais na agenda de hoje
  const conflicts = detectScheduleConflicts(state.commitments, state.activeDate);
  if (conflicts.length > 0) {
    const first = conflicts[0];
    const key = `conflict:${state.activeDate}:${first.commitmentAId}:${first.commitmentBId}:${first.overlapStart}-${first.overlapEnd}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'schedule_conflict',
        headline: `Conflito hoje (${first.overlapStart}–${first.overlapEnd})`,
        detail: `"${first.commitmentATitle}" sobrepõe "${first.commitmentBTitle}".`,
        severity: 'media',
      });
    }
  }

  if (triggers.length === 0) {
    return {
      shouldInvokeAi: false,
      triggers: [],
      silenceReason:
        'Nenhum acontecimento próximo, retorno pendente, limitação em reavaliação, alerta climático ou conflito exige contato agora.',
    };
  }

  return {
    shouldInvokeAi: true,
    triggers,
    silenceReason: '',
  };
}
