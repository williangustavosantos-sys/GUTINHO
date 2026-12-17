import { getDayOfWeekIndex, getLocalizedWeekdayName } from './guto-plans';
import { shiftIsoDate } from './guto-seed';
import {
  collectActivePhysicalLimitations,
  detectScheduleConflicts,
  getActiveMemories,
  getMemoriesNeedingFollowUp,
  parseTimeToMinutes,
} from './guto-engine';
import { getActiveOperationalFacts } from './guto-memory';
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
    | 'commitment_impacts_workout'
    | 'injury_vs_workout'
    | 'memory_followup'
    | 'missed_workout'
    | 'multi_day_absence'
    | 'xp_protection_review'
    | 'contextual_tough_day'
    | 'planned_action_due'
    | 'positive_milestone';
  headline: string;
  detail: string;
  severity: 'alta' | 'media';
  commitmentId?: string;
}

export interface DeterministicProactiveScan {
  shouldInvokeAi: boolean;
  triggers: ProactiveTriggerSignal[];
  silenceReason: string;
}

/**
 * JRN-01 — foco da comunicacao proativa. Uma acao planejada (planned)
 * so pode virar 'executed' quando a comunicacao foi gerada PARA ela:
 * mensagem sobre ausencia/motivacao nao resolve o compromisso de
 * comunicar a evolucao semanal. Por isso, quando ha acoes planejadas
 * vencidas no scan, a avaliacao se dedica a UMA delas — a mais antiga
 * (scheduledDate, depois createdAt) — e os demais gatilhos NAO sao
 * consumidos: voltam no proximo scan, com deduplicacao, validade e
 * oportunidade preservadas. Sem acao planejada vencida, o foco e o
 * scan inteiro (comportamento anterior).
 */
export function selectProactiveFocusTriggers(
  triggers: ProactiveTriggerSignal[],
  plannedActions: NonNullable<GutoState['proactivePlannedActions']>,
): ProactiveTriggerSignal[] {
  const planned = triggers.filter((t) => t.kind === 'planned_action_due');
  if (planned.length === 0) return triggers;
  const byId = new Map(plannedActions.map((a) => [a.id, a]));
  const sorted = [...planned].sort((a, b) => {
    const aa = byId.get(a.key.slice('planned:'.length));
    const bb = byId.get(b.key.slice('planned:'.length));
    const da = aa?.scheduledDate ?? '9999-12-31';
    const db = bb?.scheduledDate ?? '9999-12-31';
    if (da !== db) return da < db ? -1 : 1;
    const ca = aa?.createdAt ?? '';
    const cb = bb?.createdAt ?? '';
    return ca < cb ? -1 : ca > cb ? 1 : 0;
  });
  return [sorted[0]];
}


/**
 * JRN-01 (contrato de comunicacao): 'executed' exige que a comunicacao
 * do acontecimento oficial REALMENTE conste da mensagem entregue. O
 * foco dedicado garante que so UMA acao e encerrada por vez; esta
 * funcao garante o conteudo, sem interpretar a semantica do modelo:
 * as ancoras sao deterministicas e extraidas do proprio summary
 * oficial ja verificado (cargas resultantes dos pares "Akg -> Bkg",
 * datas, ou o summary integral). Se o texto do modelo nao carrega o
 * fato, a linha oficial do scanner (headline) abre a mensagem e o
 * texto do modelo segue como a voz pessoal do GUTO. Nenhuma chamada
 * adicional ao modelo.
 */
export function ensurePlannedActionCommunication(params: {
  reply: string;
  state: GutoState;
  focusTriggers: ProactiveTriggerSignal[];
  plannedActions: NonNullable<GutoState['proactivePlannedActions']>;
}): string {
  const { reply, state, focusTriggers, plannedActions } = params;
  const byId = new Map(plannedActions.map((a) => [a.id, a]));
  let finalText = reply;
  for (const trigger of focusTriggers) {
    if (trigger.kind !== 'planned_action_due' || !trigger.key.startsWith('planned:')) continue;
    const action = byId.get(trigger.key.slice('planned:'.length));
    if (!action) continue;
    if (action.kind === 'weekly_opening') {
      // CONTRATO DE TREINO v1.2: havendo relatorio de revisao de
      // programa, a comunicacao e composta das MUDANCAS ESTRUTURAIS
      // oficiais (nunca de cargas). O caminho de cargas abaixo resta
      // apenas para acoes legadas sem relatorio v1.2.
      const structural = weeklyOpeningStructural(state, action);
      if (structural) {
        const official = composeStructuralOpeningMessage(state, structural);
        finalText = replyMentionsStructuralFacts(finalText, structural, action.summary)
          ? official
          : `${official}
${finalText}`;
        continue;
      }
      const facts = weeklyOpeningFacts(state, action);
      if (facts.length > 0) {
        // JRN-01 (resultado oficial): a comunicacao da evolucao e
        // COMPOSTA do resultado oficial do motor — nunca do texto do
        // modelo (presenca da carga nao garante o acontecimento certo:
        // "A remada esta com 11 kg" e "Seu supino ainda nao subiu para
        // 11 kg" passavam no teste de ancoras). O texto do modelo so
        // entra como dimensao relacional, e somente quando NAO menciona
        // os fatos oficiais — nao pode substituir nem contradizer.
        const official = composeWeeklyOpeningMessage(state, facts);
        finalText = replyMentionsWeeklyFacts(finalText, facts, action.summary)
          ? official
          : `${official}
${finalText}`;
        continue;
      }
    }
    if (proactiveReplyCoversOfficialSummary(finalText, action.summary)) continue;
    finalText = `${trigger.headline}
${finalText}`;
  }
  return finalText;
}

interface WeeklyOpeningStructural {
  outcome: 'EVOLVE' | 'ADAPT_REDUCE';
  changes: NonNullable<WeeklyCycleReport['changes']>;
}

type WeeklyCycleReport = NonNullable<GutoState['weeklyCycleReports']>[number];

/** Relatorio de revisao de programa (v1.2) da semana da acao, quando a
 *  abertura comunica evolucao/ajuste estrutural oficial. */
function weeklyOpeningStructural(
  state: GutoState,
  action: PlannedAction,
): WeeklyOpeningStructural | null {
  const report = (state.weeklyCycleReports ?? []).find(
    (r) => r.weekStart === shiftIsoDate(action.scheduledDate, -7),
  );
  if (!report?.outcome || (report.outcome !== 'EVOLVE' && report.outcome !== 'ADAPT_REDUCE')) {
    return null;
  }
  const changes = report.changes ?? [];
  if (changes.length === 0) return null;
  return { outcome: report.outcome, changes };
}

/** Comunicacao afirmativa da evolucao ESTRUTURAL, composta somente do
 *  resultado oficial da revisao de programa — sem cargas, sem inventar
 *  facilidade ou execucao alem do relatorio. */
function composeStructuralOpeningMessage(
  state: GutoState,
  structural: WeeklyOpeningStructural,
): string {
  const lang = state.settings.language;
  const userName = state.settings.userName?.trim() ?? '';
  const greet = userName ? `${userName}, ` : '';
  const list = structural.changes.map((c) => c.detail).join('; ');
  if (lang === 'en-US') {
    return structural.outcome === 'EVOLVE'
      ? `${greet}I closed out last week and already evolved your training: ${list}. Let's go together! We're on the right track!`
      : `${greet}I closed out the week and adjusted your training: ${list}. Let's go together! We're on the right track!`;
  }
  if (lang === 'it-IT') {
    return structural.outcome === 'EVOLVE'
      ? `${greet}ho chiuso la settimana scorsa e ho già fatto evolvere il tuo allenamento: ${list}. Andiamo insieme! Siamo sulla strada giusta!`
      : `${greet}ho chiuso la settimana e ho aggiustato il tuo allenamento: ${list}. Andiamo insieme! Siamo sulla strada giusta!`;
  }
  return structural.outcome === 'EVOLVE'
    ? `${greet}fechei a semana passada e já evoluí seu treino: ${list}. Vamos juntos nessa! Estamos no caminho certo!`
    : `${greet}fechei a semana e ajustei seu treino: ${list}. Vamos juntos nessa! Estamos no caminho certo!`;
}

/** O texto do modelo menciona fato estrutural oficial (exercicio
 *  alterado ou numero da mudanca)? Quem menciona faz afirmacao sobre o
 *  resultado — nao verificavel sem semantica — e fica fora da mensagem. */
function replyMentionsStructuralFacts(
  reply: string,
  structural: WeeklyOpeningStructural,
  summary: string,
): boolean {
  const norm = normalizeForCoverage(reply);
  // Na abertura v1.2 o GUTO nao comunica cargas: texto do modelo que
  // menciona carga (ex.: a negacao "ainda nao subiu para 11 kg") faz
  // afirmacao sobre um fato que nao e dele — fica fora da mensagem.
  if (/\d+(?:\.\d+)?kg/.test(norm)) return true;
  for (const c of structural.changes) {
    if (norm.includes(normalizeForCoverage(c.exerciseName))) return true;
    // Token distintivo do nome oficial (ex.: "supino", "agachamento")
    // tambem e mencao ao fato — afirmacao sobre o exercicio alterado.
    const tokens = normalizeForCoverage(c.exerciseName)
      .split(' ')
      .filter((t) => t.length >= 4);
    if (tokens.some((t) => norm.includes(t))) return true;
    // O nome do exercicio NOVO (troca) tambem e fato oficial.
    const detailNorm = normalizeForCoverage(c.detail);
    if (c.kind === 'exercise_swap') {
      const target = detailNorm.split(/substituido por|replaced by|sostituito con/).pop()?.trim();
      if (target && norm.includes(target)) return true;
    }
    void detailNorm;
  }
  const summaryNumbers = new Set(summary.match(/\d+(?:\.\d+)?/g) ?? []);
  const replyNumbers = new Set(reply.match(/\d+(?:\.\d+)?/g) ?? []);
  for (const n of summaryNumbers) {
    if (replyNumbers.has(n)) return true;
  }
  return false;
}

interface WeeklyOpeningFact {
  exerciseName: string;
  previousLoadKg: number;
  nextLoadKg: number;
  decision: 'PROGRESS' | 'REGRESS';
}

type PlannedAction = NonNullable<GutoState['proactivePlannedActions']>[number];

/**
 * O resultado oficial do motor para a abertura da semana: primeiro o
 * WeeklyCycleReport da semana da acao (decisoes aplicadas como carga
 * aprendida); na ausencia dele, os pares do proprio summary oficial
 * renderizado pelo motor ("Nome Akg -> Bkg; ...").
 */
function weeklyOpeningFacts(state: GutoState, action: PlannedAction): WeeklyOpeningFact[] {
  const report = (state.weeklyCycleReports ?? []).find(
    (r) => r.weekStart === shiftIsoDate(action.scheduledDate, -7),
  );
  const fromReport = (report?.decisions ?? [])
    .filter(
      (d) =>
        d.appliedVia === 'learned_load' && (d.decision === 'PROGRESS' || d.decision === 'REGRESS'),
    )
    .map((d) => ({
      exerciseName: d.exerciseName,
      previousLoadKg: d.previousLoadKg,
      nextLoadKg: d.nextLoadKg,
      decision: d.decision as 'PROGRESS' | 'REGRESS',
    }));
  if (fromReport.length > 0) return fromReport;
  const facts: WeeklyOpeningFact[] = [];
  for (const segment of action.summary.split(';')) {
    const m = segment.match(/(.+?)\s+(\d+(?:\.\d+)?)kg\s*→\s*(\d+(?:\.\d+)?)kg/);
    if (!m) continue;
    const name = m[1].replace(/^.*?aplicada:\s*/i, '').trim();
    const prev = Number(m[2]);
    const next = Number(m[3]);
    if (!name || next === prev) continue;
    facts.push({
      exerciseName: name,
      previousLoadKg: prev,
      nextLoadKg: next,
      decision: next > prev ? 'PROGRESS' : 'REGRESS',
    });
  }
  return facts;
}

/**
 * Comunicacao afirmativa da evolucao, composta SOMENTE das evidencias
 * do motor (exercicio, carga anterior, carga nova), na identidade e no
 * idioma do GUTO — sem inventar facilidade, evolucao ou execucao alem
 * do que o fechamento semanal aplicou.
 */
function composeWeeklyOpeningMessage(state: GutoState, facts: WeeklyOpeningFact[]): string {
  const lang = state.settings.language;
  const userName = state.settings.userName?.trim() ?? '';
  const greet = userName ? `${userName}, ` : '';
  const list = facts
    .map((f) =>
      lang === 'en-US'
        ? `${f.exerciseName} from ${f.previousLoadKg}kg to ${f.nextLoadKg}kg`
        : lang === 'it-IT'
          ? `${f.exerciseName} da ${f.previousLoadKg}kg a ${f.nextLoadKg}kg`
          : `${f.exerciseName} de ${f.previousLoadKg}kg para ${f.nextLoadKg}kg`,
    )
    .join('; ');
  const hasRegress = facts.some((f) => f.decision === 'REGRESS');
  if (lang === 'en-US') {
    return hasRegress
      ? `${greet}I closed out the week and adjusted your training: ${list}. Let's go together! We're on the right track!`
      : `${greet}I closed out last week and already evolved your training: ${list}. Let's go together! We're on the right track!`;
  }
  if (lang === 'it-IT') {
    return hasRegress
      ? `${greet}ho chiuso la settimana e ho aggiustato il tuo allenamento: ${list}. Andiamo insieme! Siamo sulla strada giusta!`
      : `${greet}ho chiuso la settimana scorsa e ho già fatto evolvere il tuo allenamento: ${list}. Andiamo insieme! Siamo sulla strada giusta!`;
  }
  return hasRegress
    ? `${greet}fechei a semana e ajustei seu treino: ${list}. Vamos juntos nessa! Estamos no caminho certo!`
    : `${greet}fechei a semana passada e já evoluí seu treino: ${list}. Vamos juntos nessa! Estamos no caminho certo!`;
}

/**
 * O texto do modelo menciona algum fato oficial (nome do exercicio ou
 * qualquer carga do summary)? Mencionar e fazer afirmacao sobre o
 * resultado — e afirmacao do modelo sobre o fato oficial nao e
 * verificavel sem semantica (negacao e troca de exercicio passavam).
 * Por isso, quem menciona fica FORA da mensagem entregue.
 */
function replyMentionsWeeklyFacts(
  reply: string,
  facts: WeeklyOpeningFact[],
  summary: string,
): boolean {
  const norm = normalizeForCoverage(reply);
  for (const f of facts) {
    if (norm.includes(normalizeForCoverage(f.exerciseName))) return true;
    if (norm.includes(`${f.previousLoadKg}kg`) || norm.includes(`${f.nextLoadKg}kg`)) return true;
  }
  const loads = normalizeForCoverage(summary).match(/\d+(?:\.\d+)?kg/g) ?? [];
  return loads.some((tok) => norm.includes(tok));
}

function normalizeForCoverage(text: string): string {
  return normalizeText(text)
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)\s+kg/g, '$1kg')
    .replace(/\s+/g, ' ');
}

function proactiveReplyCoversOfficialSummary(reply: string, summary: string): boolean {
  const normReply = normalizeForCoverage(reply);
  const normSummary = normalizeForCoverage(summary);
  // Ancoras de carga: pares "Akg -> Bkg" do summary oficial (formato do
  // motor em closeWeeklyCycle); o fato a comunicar e o valor RESULTANTE
  // (primeira carga de cada segmento apos a seta).
  const resultLoads: string[] = [];
  for (const segment of normSummary.split('→').slice(1)) {
    const m = segment.match(/\d+(?:\.\d+)?kg/);
    if (m) resultLoads.push(m[0]);
  }
  if (resultLoads.length === 0) {
    // Formato sem seta (ex.: "de 10 para 11 kg"): a ancora e a ultima
    // carga do summary — o valor resultante.
    const allLoads = normSummary.match(/\d+(?:\.\d+)?kg/g) ?? [];
    if (allLoads.length > 0) resultLoads.push(allLoads[allLoads.length - 1]);
  }
  if (resultLoads.length > 0) {
    return resultLoads.every((tok) => normReply.includes(tok));
  }
  // Ancoras de data presentes no summary oficial.
  const dates = normSummary.match(/\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}/g) ?? [];
  if (dates.length > 0) {
    return dates.every((d) => normReply.includes(d));
  }
  // Sem ancora estrutural: so o summary integral conta como cobertura.
  return normSummary.length > 0 && normReply.includes(normSummary);
}

export function isLocalQuietHours(now: Date, timeZone: string): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const mins = h * 60 + m;
    // Silêncio noturno respeitoso: 22:30 até 07:00 no fuso local da pessoa
    return mins >= 22 * 60 + 30 || mins < 7 * 60;
  } catch {
    return false;
  }
}

/**
 * Estágio 1 da Proatividade (100% determinístico · 0 chamadas de IA · custo zero).
 * Avalia sinais reais da trajetória — SEM teto arbitrário de contatos por dia
 * (age sempre que houver acontecimento real inédito, respeitando silêncio noturno
 * e deduplicação do mesmo evento; dormência NÃO pausa a proatividade no Beta 1).
 */
export function scanDeterministicProactiveTriggers(
  state: GutoState,
  options?: {
    weather?: LocalWeatherSnapshot | null;
    now?: Date;
    enforceQuietHours?: boolean;
  },
): DeterministicProactiveScan {
  // Respeita silêncio noturno no fuso local quando em varredura automática de fundo
  if (
    options?.enforceQuietHours &&
    isLocalQuietHours(options.now ?? new Date(), state.timezone ?? 'UTC')
  ) {
    return {
      shouldInvokeAi: false,
      triggers: [],
      silenceReason: `Silêncio noturno respeitado no fuso local (${state.timezone}).`,
    };
  }

  const handled = new Set(state.proactive.handledTriggerKeys);

  // Percurso estruturado primeiro (categoria oficial); o título é rede de
  // segurança multilíngue (PT/IT/EN) para compromissos categorizados à mão.
  const TRAVEL_TITLE_HINTS = ['viagem', 'viaggio', 'trip', 'travel', 'flight', 'voo'];
  const isTravelCommitment = (c: GutoState['commitments'][number]) =>
    c.category === 'viagem' ||
    TRAVEL_TITLE_HINTS.some((hint) => normalizeText(c.title).includes(hint));
  const triggers: ProactiveTriggerSignal[] = [];

  // 1. Viagens confirmadas nos próximos 2 dias (0 a 48h)
  const tomorrow = shiftIsoDate(state.activeDate, 1);
  const inTwoDays = shiftIsoDate(state.activeDate, 2);
  const upcomingTrips = state.commitments.filter(
    (c) =>
      c.status === 'pendente' &&
      c.date >= state.activeDate &&
      c.date <= inTwoDays &&
      isTravelCommitment(c),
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

  // 2. Viagens cuja data prevista já passou e ainda estão em aberto
  const overdueTrips = state.commitments.filter(
    (c) =>
      c.status === 'pendente' &&
      (c.endDate ?? c.date) < state.activeDate &&
      isTravelCommitment(c),
  );

  for (const trip of overdueTrips) {
    const key = `trip-return:${trip.id}:${state.activeDate}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'trip_return_followup',
        headline: `Retorno de viagem previsto (${trip.title})`,
        detail: `A viagem "${trip.title}" estava registrada para ${trip.date}${trip.endDate ? ` a ${trip.endDate}` : ''} e segue aberta no Percurso. Pergunte naturalmente como foi e se já voltaram à rotina.`,
        severity: 'media',
      });
    }
  }

  // 3. Clima severo real na cidade calibrada enquanto a Missão de hoje está pendente
  const weather = options?.weather;
  if (
    weather?.available &&
    weather.isHazardous &&
    state.workout.status !== 'concluido' &&
    state.workout.status !== 'descanso' &&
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

  // 4. Limitação física ativa colidindo com a sessão de hoje — fonte ÚNICA:
  // collectActivePhysicalLimitations (fatos operacionais + memórias +
  // observations da calibragem, o campo oficial do treino).
  const activeLimitationTexts = collectActivePhysicalLimitations(state);
  if (state.workout.status !== 'concluido' && state.workout.status !== 'descanso' && activeLimitationTexts.length > 0) {
    const risks = scanSessionBiomechanicalRisks(
      state.workout.exercises,
      activeLimitationTexts,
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

  // 5. Ciclo de vida da memória: limitações que atingiram a data de reavaliação
  const followUpMems = getMemoriesNeedingFollowUp(state);
  for (const mem of followUpMems) {
    const key = `mem-followup:${mem.id}:${state.activeDate}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'memory_followup',
        headline: `Reavaliação de limitação: ${mem.content}`,
        detail: `Limitação registrada em ${mem.createdAt.slice(0, 10)} precisa de checagem real antes de encerrar.`,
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
        commitmentId: first.commitmentAId,
      });
    }
  }

  // 6b. Compromisso confirmado na versão atual colidindo com a janela do treino executável de hoje
  if (
    state.workout.status !== 'concluido' &&
    state.workout.status !== 'descanso' &&
    state.workout.exercises.length > 0
  ) {
    const workoutStartMin = parseTimeToMinutes(state.workout.scheduledTime);
    const workoutDuration = Math.max(15, state.workout.durationMin || 45);
    if (workoutStartMin !== null) {
      const workoutEndMin = workoutStartMin + workoutDuration;
      const todayActiveCommitments = state.commitments.filter(
        (c) => c.status === 'pendente' && c.date === state.activeDate,
      );
      for (const cmt of todayActiveCommitments) {
        const cStart = parseTimeToMinutes(cmt.startTime);
        const cEnd = parseTimeToMinutes(cmt.endTime);
        if (cStart === null || cEnd === null) continue;
        if (cStart < workoutEndMin && workoutStartMin < cEnd) {
          const key = `workout-commitment-impact:${cmt.id}:${cmt.date}:${cmt.startTime}-${cmt.endTime}:${state.workout.scheduledTime}`;
          if (!handled.has(key)) {
            const coachLimitNote =
              state.weeklyPlan.allowSessionAdaptation === false
                ? ` ATENÇÃO: o Coach ${state.weeklyPlan.coachName ?? ''} desabilitou adaptação automática da sessão — se criar Card de sugestão na Agenda, deixe claro que é apenas sugestão de horário e NÃO remarca o treino oficial das ${state.workout.scheduledTime}.`
                : state.weeklyPlan.prescribedBy === 'coach'
                  ? ` Prescrição semanal do Coach ${state.weeklyPlan.coachName ?? ''} deve ser preservada; para antecipar/remarcar a sessão de hoje em Card, use propose_commitment_change com rescheduleTodayWorkout=true.`
                  : ` Para antecipar/remarcar a sessão de hoje em Card, use propose_commitment_change com rescheduleTodayWorkout=true.`;
            triggers.push({
              key,
              kind: 'commitment_impacts_workout',
              headline: `Compromisso "${cmt.title}" (${cmt.startTime}–${cmt.endTime}) colide com o treino de hoje (${state.workout.scheduledTime})`,
              detail: `O compromisso confirmado "${cmt.title}" em ${cmt.date} (${cmt.startTime}–${cmt.endTime}) sobrepõe o treino "${state.workout.title}" (${state.workout.scheduledTime}, ${workoutDuration} min). Avalie se vale preparar alternativa ou pedir confirmação em Card — ou ficar em silêncio se não ajudar.${coachLimitNote}`,
              severity: 'alta',
              commitmentId: cmt.id,
            });
          }
        }
      }
    }
  }

  // 7. Treino planejado de ontem que não aconteceu (sem proteção de XP ativa)
  const yesterday = shiftIsoDate(state.activeDate, -1);
  const createdBeforeToday = !state.duoCreatedAt || state.duoCreatedAt <= yesterday;
  if (createdBeforeToday && !state.xpProtection.active && state.weeklyPlan?.days?.length) {
    const yDow = getDayOfWeekIndex(yesterday);
    const yPlan = state.weeklyPlan.days.find((d) => d.dayOfWeek === yDow);
    const yWasPlannedTraining = Boolean(yPlan && !yPlan.isRestDay && yPlan.exercises.length > 0);
    const yValidated = state.validatedWorkoutDates.includes(yesterday);
    if (yWasPlannedTraining && !yValidated) {
      const key = `missed-workout:${yesterday}`;
      if (!handled.has(key)) {
        triggers.push({
          key,
          kind: 'missed_workout',
          headline: `Treino de ontem (${yPlan?.title}) não rolou`,
          detail: `Ontem (${yesterday}) tinha "${yPlan?.title}" previsto no plano e não houve conclusão. Cheque com naturalidade (sem bronca genérica) se aconteceu algo ou se precisa ajustar a semana.`,
          severity: 'media',
        });
      }
    }
  }

  // 8. Ausência prolongada (3+ dias consecutivos sem atividade alguma e sem proteção de XP)
  const createdThreeDaysAgo =
    Boolean(state.duoCreatedAt) && state.duoCreatedAt! <= shiftIsoDate(state.activeDate, -3);
  if (createdThreeDaysAgo && !state.xpProtection.active) {
    const last3Dates = [
      shiftIsoDate(state.activeDate, -1),
      shiftIsoDate(state.activeDate, -2),
      shiftIsoDate(state.activeDate, -3),
    ];
    const zeroActivity = last3Dates.every(
      (d) => (state.xpByDate[d] ?? 0) === 0 && !state.validatedWorkoutDates.includes(d),
    );
    if (zeroActivity) {
      const key = `multi-day-absence:${state.activeDate}`;
      if (!handled.has(key)) {
        triggers.push({
          key,
          kind: 'multi_day_absence',
          headline: '3 dias seguidos sem sinal na rotina',
          detail: `Nenhum registro nos dias ${last3Dates.join(', ')}. Chegue como amigo de verdade para saber se está tudo bem — sem cobrar XP nem dar sermão.`,
          severity: 'alta',
        });
      }
    }
  }

  // 9. Proteção de XP ativa que já passou da data de revisão ou tem mais de 3 dias sem viagem ativa
  if (state.xpProtection.active) {
    const activatedDate = state.xpProtection.activatedAt?.slice(0, 10);
    const reviewDue =
      (state.xpProtection.reviewAfterDate && state.xpProtection.reviewAfterDate <= state.activeDate) ||
      (activatedDate && activatedDate <= shiftIsoDate(state.activeDate, -3) && upcomingTrips.length === 0);
    if (reviewDue) {
      const key = `xp-prot-review:${state.activeDate}`;
      if (!handled.has(key)) {
        triggers.push({
          key,
          kind: 'xp_protection_review',
          headline: 'Revisão da Proteção de XP ativa',
          detail: `Proteção ativa desde ${activatedDate ?? 'dias atrás'} (${state.xpProtection.reason ?? 'motivo anterior'}). Pergunte se já dá para voltar ao ritmo normal ou manter protegida.`,
          severity: 'media',
        });
      }
    }
  }

  // 10. Contexto de rotina / dia difícil que coincide com o dia da semana ou data atual
  const todayWeekdayPt = normalizeText(getLocalizedWeekdayName(state.activeDate, 'pt-BR')).split('-')[0];
  const todayWeekdayIt = normalizeText(getLocalizedWeekdayName(state.activeDate, 'it-IT'));
  const todayWeekdayEn = normalizeText(getLocalizedWeekdayName(state.activeDate, 'en-US'));
  const contextualMems = getActiveMemories(state).filter(
    (m) => m.category === 'rotina' || m.category === 'acontecimento',
  );
  for (const mem of contextualMems) {
    const norm = normalizeText(mem.content);
    const matchesWeekday =
      norm.includes(todayWeekdayPt) ||
      norm.includes(todayWeekdayIt) ||
      norm.includes(todayWeekdayEn) ||
      norm.includes(state.activeDate);
    const isHeavyContext =
      norm.includes('tarde') ||
      norm.includes('dificil') ||
      norm.includes('puxad') ||
      norm.includes('pesad') ||
      norm.includes('aperta') ||
      norm.includes('mae') ||
      norm.includes('viagem') ||
      norm.includes('late') ||
      norm.includes('tardi') ||
      norm.includes('difficile');
    if (matchesWeekday && isHeavyContext && state.workout.status !== 'concluido') {
      const key = `tough-day:${mem.id}:${state.activeDate}`;
      if (!handled.has(key)) {
        triggers.push({
          key,
          kind: 'contextual_tough_day',
          headline: `Dia puxado previsto na memória: ${mem.content}`,
          detail: `Hoje (${getLocalizedWeekdayName(state.activeDate, state.settings.language)}) coincide com o contexto salvo "${mem.content}". Avalie se vale mandar um toque rápido oferecendo adaptar antes de o dia embolar — ou ficar em silêncio.`,
          severity: 'media',
        });
      }
    }
  }

  // 11. Ações proativas programadas e ainda válidas (F05/F06/F09) — ignora rigorosamente qualquer ação invalidada!
  const activeCommitmentIds = new Set(
    state.commitments.filter((c) => c.status !== 'cancelado').map((c) => c.id),
  );
  const duePlanned = (state.proactivePlannedActions ?? []).filter((act) => {
    if (act.status !== 'planned') return false;
    if (act.scheduledDate > state.activeDate) return false;
    if (act.commitmentId && !activeCommitmentIds.has(act.commitmentId)) {
      return false;
    }
    return true;
  });
  for (const act of duePlanned) {
    const key = `planned:${act.id}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'planned_action_due',
        headline:
          act.kind === 'post_event_outcome'
            ? `Checagem de desfecho: ${act.summary}`
            : act.kind === 'weekly_opening'
              ? `Abertura da semana: ${act.summary}`
              : `Preparo combinado: ${act.summary}`,
        detail: `${act.summary} (agendado para ${act.scheduledDate}). Avalie se vale acompanhar agora ou ficar em silêncio.`,
        severity: act.kind === 'pre_event_prep' ? 'alta' : 'media',
      });
    }
  }

  // 12. Iniciativa positiva / reconhecimento genuíno de consistência real (F07)
  const completedMissionsCount = Object.values(state.dailyMissions ?? {}).filter(
    (m) => m.status === 'COMPLETED',
  ).length;
  const milestoneHits = [3, 5, 7, 14, 21, 30];
  if (milestoneHits.includes(completedMissionsCount)) {
    const key = `positive-milestone:${completedMissionsCount}`;
    if (!handled.has(key)) {
      triggers.push({
        key,
        kind: 'positive_milestone',
        headline: `Marco real de consistência: ${completedMissionsCount} missões oficiais concluídas`,
        detail: `A Dupla chegou a ${completedMissionsCount} missões oficiais cumpridas de verdade. Avalie se vale reconhecer brevemente esse ritmo — sem exagero nem clichê — ou permanecer em silêncio.`,
        severity: 'media',
      });
    }
  }

  if (triggers.length === 0) {
    return {
      shouldInvokeAi: false,
      triggers: [],
      silenceReason:
        'Nenhum acontecimento próximo, ação planejada válida, marco real, treino perdido, ausência, limitação, alerta climático ou conflito exige contato agora.',
    };
  }

  return {
    shouldInvokeAi: true,
    triggers,
    silenceReason: '',
  };
}
