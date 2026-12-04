import { Type, type FunctionDeclaration } from '@google/genai';
import {
  adaptWorkoutForMinutes,
  appendDecisionAudit,
  awardIdempotentXp,
  calculateEvolutionStage,
  calculateFreeWindows,
  calculateNutritionSummary,
  calculateStreakDays,
  calculateWorkoutSummary,
  detectScheduleConflicts,
  formatMinutesToTime,
  generateDeterministicId,
  getActiveMemories,
  getMemoriesNeedingFollowUp,
  parseTimeToMinutes,
  swapWorkoutExercise,
} from './guto-engine';
import {
  findCompatibleExerciseAlternatives,
  normalizeText,
  scanSessionBiomechanicalRisks,
} from './guto-training-kb';
import {
  calculateFoodSubstitution,
  computeMacrosForGrams,
  lookupFoodInTable,
  validateNutritionalPortionBounds,
} from './guto-nutrition-kb';
import { shiftIsoDate } from './guto-seed';
import type { LocalWeatherSnapshot } from './guto-weather';
import type {
  AppTab,
  CommitmentCategory,
  CommitmentPriority,
  EquipmentType,
  GutoState,
  MealCategory,
  MealEntry,
  MemoryCategory,
  MemoryEntry,
  PendingProposal,
  ToolExecutionResult,
} from './guto-types';

export type CapabilityPermission = 'read' | 'safe_autonomous' | 'requires_consent';
export type CapabilityDomain = 'core' | 'training' | 'nutrition' | 'meta' | 'proactive';

export interface CapabilityRuntimeContext {
  liveWeather?: LocalWeatherSnapshot | null;
  userMessage?: string;
  mode?: 'chat' | 'proactive';
}

export interface GutoCapability {
  name: string;
  domain: CapabilityDomain;
  permission: CapabilityPermission;
  humanLabel: string;
  declaration: FunctionDeclaration;
  execute: (
    state: GutoState,
    args: Record<string, unknown>,
    runtime?: CapabilityRuntimeContext,
  ) => { nextState: GutoState; result: ToolExecutionResult };
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length > 0 ? t : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

const VALID_EQUIPMENTS: EquipmentType[] = [
  'barra',
  'halteres',
  'maquina',
  'cabo',
  'peso_corporal',
  'banco',
];

const VALID_MEAL_CATEGORIES: MealCategory[] = [
  'cafe',
  'almoco',
  'lanche',
  'jantar',
  'pos_treino',
];

const VALID_MEMORY_CATEGORIES: MemoryCategory[] = [
  'preferencia',
  'restricao',
  'objetivo',
  'rotina',
  'decisao',
  'acontecimento',
  'limitacao',
  'ambiente',
  'hipotese',
];

/**
 * Guardião determinístico de recusa explícita do usuário no turno atual.
 * Impede que uma ferramenta autônoma ou de alteração de dieta/treino execute
 * quando o usuário explicitamente pediu para NÃO mexer/alterar/salvar.
 */
export function detectExplicitMutationRefusal(
  userMessage: string | undefined,
  toolName: string,
): string | null {
  if (!userMessage) return null;
  const norm = normalizeText(userMessage);

  const blocksWorkout =
    toolName === 'adapt_today_workout' &&
    /\b(nao\s+(altera|altere|adapta|adapte|mexe|mexa|muda|mude|troca|troque)\b.*(treino|exercicio|carga|sessao|missao)|nao\s+quero\s+(adaptar|alterar|mudar|trocar)\b|deixa\s+(o\s+treino\s+)?como\s+esta|so\s+(me\s+fala|consulta|sugere|opina|diz)\b(?!.*(adapta|troca|muda)))/.test(
      norm,
    );

  if (blocksWorkout) {
    return 'Recusa explícita detectada: o usuário pediu para não alterar o treino neste turno. Apenas oriente sem modificar a sessão.';
  }

  const blocksDietWrite =
    (toolName === 'propose_official_diet_change' || toolName === 'log_daily_intake') &&
    /\b(nao\s+(salva|salve|altera|altere|muda|mude|registra|registre)\b.*(dieta|plano|refeicao|hoje)|so\s+(me\s+da|da)\s+a\s+sugestao|apenas\s+sugestao)/.test(
      norm,
    );

  if (blocksDietWrite) {
    return 'Recusa explícita detectada: o usuário pediu apenas sugestão sem salvar ou alterar a dieta oficial.';
  }

  const blocksGenericAutonomous =
    (toolName === 'adapt_today_workout' ||
      toolName === 'set_xp_protection' ||
      toolName === 'propose_official_diet_change') &&
    /\b(nao\s+mexe\s+em\s+nada|nao\s+altera\s+nada|nao\s+faca\s+nenhuma\s+alteracao|nao\s+muda\s+nada)\b/.test(
      norm,
    );

  if (blocksGenericAutonomous) {
    return 'Recusa explícita detectada: o usuário pediu para não fazer alterações no plano agora.';
  }

  return null;
}

/**
 * Registro Único de Capacidades do GUTO (Single Source of Truth).
 * Organizado em domínios para carregamento progressivo (menor custo de tokens por turno)
 * sem jamais perder operação transversal (via auto-montagem + unlock_capabilities).
 *
 * Princípio de autoridade: fatos oficiais (gramas da dieta, cargas atuais, IDs de propostas)
 * vêm sempre do estado do aplicativo — nunca confiados cegamente ao modelo.
 */
export const GUTO_CAPABILITIES: ReadonlyArray<GutoCapability> = [
  // =========================================================================
  // DOMAIN: CORE (Always mounted — lean cross-domain spine)
  // =========================================================================
  {
    name: 'query_memory_and_journey',
    domain: 'core',
    permission: 'read',
    humanLabel: 'Consulta de percurso e memória',
    declaration: {
      name: 'query_memory_and_journey',
      description: 'Lê memórias ativas/em acompanhamento, compromissos, conflitos, janelas livres e propostas pendentes.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          topicQuery: { type: Type.STRING, description: 'Filtro opcional por tema.' },
          date: { type: Type.STRING, description: 'Data YYYY-MM-DD opcional.' },
        },
      },
    },
    execute: (state, args) => {
      const topicQuery = asString(args.topicQuery) ?? undefined;
      const targetDate = asString(args.date) ?? state.activeDate;
      const activeMemories = getActiveMemories(state, { query: topicQuery, includeNeedsFollowUp: true });
      const followUpMemories = getMemoriesNeedingFollowUp(state);
      const upcomingCommitments = state.commitments.filter(
        (c) => c.date >= state.activeDate && c.status !== 'cancelado',
      );
      const overduePendingCommitments = state.commitments.filter(
        (c) => c.date < state.activeDate && c.status === 'pendente',
      );
      const conflicts = detectScheduleConflicts(state.commitments, targetDate);
      const freeWindows = calculateFreeWindows(state.commitments, targetDate);
      const pendingProposals = state.proposals.filter((p) => p.status === 'pending');

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Percurso consultado',
          summary: `${activeMemories.length} memórias, ${upcomingCommitments.length} compromissos futuros, ${pendingProposals.length} propostas pendentes.`,
          data: {
            activeDate: state.activeDate,
            memories: activeMemories.slice(0, 15).map((m) => ({
              id: m.id,
              category: m.category,
              scope: m.scope,
              status: m.status,
              expiresAt: m.expiresAt,
              followUpAfter: m.followUpAfter,
              content: m.content,
            })),
            memoriesNeedingFollowUp: followUpMemories.map((m) => ({
              id: m.id,
              category: m.category,
              content: m.content,
            })),
            commitments: upcomingCommitments.map((c) => ({
              id: c.id,
              date: c.date,
              interval: `${c.startTime}-${c.endTime}`,
              title: c.title,
              category: c.category,
              status: c.status,
            })),
            overduePendingCommitments: overduePendingCommitments.map((c) => ({
              id: c.id,
              date: c.date,
              title: c.title,
              category: c.category,
            })),
            conflictsOnDate: conflicts,
            freeWindowsOnDate: freeWindows,
            pendingProposals: pendingProposals.map((p) => ({
              id: p.id,
              type: p.type,
              title: p.title,
              summary: p.summary,
              date: p.payload.date,
            })),
          },
        },
      };
    },
  },
  {
    name: 'record_temporary_context',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Contexto atualizado',
    declaration: {
      name: 'record_temporary_context',
      description: 'Salva contexto temporário (dor, sono, falta de item) ou encerra/supera memória anterior.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, description: 'limitacao, acontecimento, hipotese ou decisao.' },
          content: { type: Type.STRING, description: 'Resumo objetivo.' },
          validForDays: { type: Type.NUMBER, description: 'Dias (1 a 14; default 1).' },
          supersedesQuery: { type: Type.STRING, description: 'Trecho de memória antiga a superar/resolver.' },
          resolveOnly: { type: Type.BOOLEAN, description: 'true para apenas encerrar uma limitação resolvida.' },
        },
        required: ['category', 'content'],
      },
    },
    execute: (state, args) => {
      const content = asString(args.content);
      if (!content) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Contexto vazio', error: 'Descrição obrigatória.' },
        };
      }
      const rawCat = asString(args.category) as MemoryCategory | null;
      const category: MemoryCategory =
        rawCat && VALID_MEMORY_CATEGORIES.includes(rawCat) ? rawCat : 'acontecimento';
      const days = Math.max(1, Math.min(14, Math.round(asNumber(args.validForDays) ?? (category === 'limitacao' ? 2 : 1))));
      const cutoffDate = shiftIsoDate(state.activeDate, days - 1);
      const supersedesQuery = asString(args.supersedesQuery);
      const resolveOnly = Boolean(args.resolveOnly);
      const newId = generateDeterministicId('mem-tmp');
      const nowIso = new Date().toISOString();

      let updatedCount = 0;
      const updatedMemories = state.memories.map((m) => {
        if (
          (m.status === 'active' || m.status === 'needs_followup') &&
          supersedesQuery &&
          normalizeText(m.content).includes(normalizeText(supersedesQuery))
        ) {
          updatedCount += 1;
          return resolveOnly
            ? { ...m, status: 'resolved' as const, resolvedAt: nowIso }
            : { ...m, status: 'superseded' as const, supersededById: newId };
        }
        return m;
      });

      if (resolveOnly) {
        if (updatedCount === 0) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Memória não encontrada para encerrar',
              error: 'Nenhuma memória ativa ou em acompanhamento correspondeu ao filtro informado.',
            },
          };
        }
        const summary = `${updatedCount} registro(s) encerrado(s) como resolvido(s): ${content}.`;
        return {
          nextState: appendDecisionAudit(
            { ...state, memories: updatedMemories },
            {
              toolName: 'record_temporary_context',
              humanLabel: 'Memória resolvida',
              summary,
              ok: true,
              timestamp: nowIso,
            },
          ),
          result: { ok: true, humanLabel: 'Memória resolvida', summary, data: { resolvedCount: updatedCount } },
        };
      }

      const entry: MemoryEntry = {
        id: newId,
        category,
        scope: 'temporary',
        status: 'active',
        content,
        createdAt: nowIso,
        expiresAt: category === 'limitacao' ? undefined : cutoffDate,
        followUpAfter: category === 'limitacao' ? cutoffDate : undefined,
        pinned: category === 'limitacao',
        source: 'guto',
      };

      const lifecycleNote =
        category === 'limitacao' ? `reavaliação após ${cutoffDate}` : `até ${cutoffDate}`;
      const summary =
        updatedCount > 0
          ? `Contexto atualizado (${category}, ${lifecycleNote}): "${content}" (${updatedCount} anterior superado).`
          : `Contexto anotado (${category}, ${lifecycleNote}): "${content}".`;

      const nextState = appendDecisionAudit(
        { ...state, memories: [entry, ...updatedMemories] },
        {
          toolName: 'record_temporary_context',
          humanLabel: 'Contexto salvo',
          summary,
          ok: true,
          timestamp: nowIso,
        },
      );

      // Se uma limitação física foi registrada agora, já devolvemos o impacto biomecânico na sessão inteira!
      const sessionRisks =
        category === 'limitacao'
          ? scanSessionBiomechanicalRisks(
              nextState.workout.exercises,
              getActiveMemories(nextState, { category: 'limitacao', includeNeedsFollowUp: true }).map(
                (m) => m.content,
              ),
            )
          : [];

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: 'Contexto salvo',
          summary,
          data: {
            memoryId: newId,
            expiresAt: entry.expiresAt,
            followUpAfter: entry.followUpAfter,
            supersededCount: updatedCount,
            sessionBiomechanicalRisks: sessionRisks,
          },
        },
      };
    },
  },
  {
    name: 'propose_commitment_change',
    domain: 'core',
    permission: 'requires_consent',
    humanLabel: 'Proposta de compromisso',
    declaration: {
      name: 'propose_commitment_change',
      description:
        'Cria Card de Confirmação no Percurso. mode="schedule" cria novo sem cancelar outros; mode="revise_proposal" exige targetProposalId exato para corrigir card pendente; mode="reschedule" reagenda compromisso já confirmado.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: { type: Type.STRING, description: 'schedule, revise_proposal ou reschedule.' },
          title: { type: Type.STRING, description: 'Título claro.' },
          date: { type: Type.STRING, description: 'Data YYYY-MM-DD.' },
          startTime: { type: Type.STRING, description: 'Início HH:MM.' },
          endTime: { type: Type.STRING, description: 'Término HH:MM.' },
          category: { type: Type.STRING, description: 'viagem, trabalho, saude, pessoal ou estudo.' },
          priority: { type: Type.STRING, description: 'alta, media ou baixa.' },
          targetProposalId: { type: Type.STRING, description: 'ID exato da proposta pendente (obrigatório em revise_proposal).' },
          commitmentId: { type: Type.STRING, description: 'ID do compromisso confirmado (para reschedule).' },
        },
        required: ['mode', 'title', 'date'],
      },
    },
    execute: (state, args) => {
      const rawMode = asString(args.mode) ?? 'schedule';
      const mode: 'schedule' | 'revise_proposal' | 'reschedule' =
        rawMode === 'revise_proposal' || rawMode === 'reschedule' ? rawMode : 'schedule';
      const title = asString(args.title);
      const date = asString(args.date);
      const startTime = asString(args.startTime) ?? '08:00';
      const endTime = asString(args.endTime) ?? '18:00';

      if (!title || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta inválida',
            error: 'Informe título e data YYYY-MM-DD válida.',
          },
        };
      }
      const startMin = parseTimeToMinutes(startTime);
      const endMin = parseTimeToMinutes(endTime);
      if (startMin === null || endMin === null || endMin <= startMin) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Horário inválido',
            error: 'Use HH:MM com término após o início.',
          },
        };
      }

      const rawCategory = asString(args.category) as CommitmentCategory | null;
      const inferredFromTitle: CommitmentCategory | null = normalizeText(title).includes('viagem')
        ? 'viagem'
        : null;
      const priority = (asString(args.priority) as CommitmentPriority | null) ?? 'alta';
      const targetProposalId = asString(args.targetProposalId);
      const commitmentId = asString(args.commitmentId);
      const nowIso = new Date().toISOString();

      let inheritedCategory: CommitmentCategory | null = null;
      let nextProposals = state.proposals;

      // IDENTIDADE EXPLÍCITA: NUNCA cancela outra viagem/compromisso por palavra-chave fuzzy!
      // Somente `mode === 'revise_proposal'` com ID exato substitui uma proposta pendente.
      if (mode === 'revise_proposal') {
        if (!targetProposalId) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'targetProposalId obrigatório para revisar proposta',
              error: 'Para corrigir um card pendente, informe o targetProposalId exato obtido no pulso ou em query_memory_and_journey.',
            },
          };
        }
        const targetProp = state.proposals.find(
          (p) => p.id === targetProposalId && p.status === 'pending',
        );
        if (!targetProp) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Proposta pendente não encontrada',
              error: `Nenhuma proposta pendente encontrada com ID "${targetProposalId}".`,
            },
          };
        }
        inheritedCategory = (targetProp.payload.category as CommitmentCategory | undefined) ?? null;
        nextProposals = state.proposals.map((p) =>
          p.id === targetProposalId ? { ...p, status: 'rejected' as const, resolvedAt: nowIso } : p,
        );
      }

      if (mode === 'reschedule') {
        const match = state.commitments.find(
          (c) =>
            (commitmentId && c.id === commitmentId) ||
            (!commitmentId && c.status === 'pendente' && normalizeText(c.title).includes(normalizeText(title))),
        );
        if (!match) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Compromisso confirmado não encontrado',
              error: 'Não há compromisso confirmado correspondente para reagendar. Se ainda é um card pendente, use mode="revise_proposal" com targetProposalId.',
            },
          };
        }
      }

      const category: CommitmentCategory =
        rawCategory ?? inferredFromTitle ?? inheritedCategory ?? 'pessoal';

      const proposal: PendingProposal = {
        id: generateDeterministicId('prop'),
        type: mode === 'reschedule' ? 'reschedule_commitment' : 'schedule_commitment',
        title:
          mode === 'reschedule'
            ? `Reagendar: ${title}`
            : mode === 'revise_proposal'
              ? `Confirmar (atualizado): ${title}`
              : `Confirmar no Percurso: ${title}`,
        summary: `${title} em ${date} (${formatMinutesToTime(startMin)}–${formatMinutesToTime(endMin)})`,
        impactDetail: 'Só entra oficialmente no Percurso depois que você confirmar.',
        payload: {
          commitmentId: commitmentId ?? undefined,
          title,
          date,
          startTime: formatMinutesToTime(startMin),
          endTime: formatMinutesToTime(endMin),
          category,
          priority,
        },
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...nextProposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `Card de confirmação preparado para "${title}" em ${date} (id: ${proposal.id}).`,
          proposalCreated: proposal,
          data: { proposalId: proposal.id, requiresUserConfirmation: true, mode },
        },
      };
    },
  },
  {
    name: 'resolve_commitment_status',
    domain: 'core',
    permission: 'safe_autonomous',
    humanLabel: 'Compromisso encerrado',
    declaration: {
      name: 'resolve_commitment_status',
      description: 'Marca compromisso existente no Percurso como "concluido" ou "cancelado".',
      parameters: {
        type: Type.OBJECT,
        properties: {
          commitmentId: { type: Type.STRING, description: 'ID do compromisso.' },
          titleQuery: { type: Type.STRING, description: 'Trecho do título se não tiver ID.' },
          status: { type: Type.STRING, description: 'concluido ou cancelado.' },
        },
        required: ['status'],
      },
    },
    execute: (state, args) => {
      const targetStatus = asString(args.status);
      if (targetStatus !== 'concluido' && targetStatus !== 'cancelado') {
        return {
          nextState: state,
          result: { ok: false, summary: 'Status inválido', error: 'Use "concluido" ou "cancelado".' },
        };
      }
      const idQuery = asString(args.commitmentId);
      const titleQuery = asString(args.titleQuery);
      const matches = state.commitments.filter((c) => {
        if (idQuery && c.id === idQuery) return true;
        if (titleQuery && c.status === 'pendente' && normalizeText(c.title).includes(normalizeText(titleQuery))) {
          return true;
        }
        return false;
      });

      if (matches.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Compromisso não encontrado',
            error: 'Nenhum compromisso em aberto encontrado com esse ID ou título.',
          },
        };
      }
      if (!idQuery && matches.length > 1) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Mais de um compromisso correspondente',
            error: `Existem ${matches.length} compromissos correspondentes (${matches.map((m) => `${m.id}: ${m.title}`).join(', ')}). Informe commitmentId exato.`,
          },
        };
      }

      const target = matches[0];
      const nowIso = new Date().toISOString();
      const nextCommitments = state.commitments.map((c) =>
        c.id === target.id ? { ...c, status: targetStatus as 'concluido' | 'cancelado' } : c,
      );
      const summary = `"${target.title}" (${target.date}) marcado como ${targetStatus}.`;

      return {
        nextState: appendDecisionAudit(
          { ...state, commitments: nextCommitments },
          {
            toolName: 'resolve_commitment_status',
            humanLabel: targetStatus === 'concluido' ? 'Compromisso encerrado' : 'Compromisso cancelado',
            summary,
            ok: true,
            timestamp: nowIso,
          },
        ),
        result: {
          ok: true,
          humanLabel: targetStatus === 'concluido' ? 'Compromisso encerrado' : 'Compromisso cancelado',
          summary,
          data: { commitmentId: target.id, title: target.title, status: targetStatus },
        },
      };
    },
  },
  {
    name: 'unlock_capabilities',
    domain: 'core',
    permission: 'read',
    humanLabel: 'Capacidades ativadas',
    declaration: {
      name: 'unlock_capabilities',
      description: 'Ativa ferramentas extras sob demanda se precisar operar fora dos domínios atuais: "training", "nutrition" ou "meta" (clima, XP, metas/memória permanente).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          domains: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Lista com um ou mais de: training, nutrition, meta.',
          },
        },
        required: ['domains'],
      },
    },
    execute: (state, args) => {
      const raw = Array.isArray(args.domains) ? args.domains : [];
      const valid = raw
        .map((d) => String(d).trim())
        .filter((d) => d === 'training' || d === 'nutrition' || d === 'meta');
      if (valid.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Domínio inválido',
            error: 'Informe ao menos um domínio válido: training, nutrition ou meta.',
          },
        };
      }
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Domínios carregados',
          summary: `Ferramentas dos domínios [${valid.join(', ')}] desbloqueadas para a próxima rodada.`,
          data: { unlockedDomains: valid },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: TRAINING
  // =========================================================================
  {
    name: 'get_workout_context',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Treino consultado',
    declaration: {
      name: 'get_workout_context',
      description: 'Lê treino oficial de hoje (exercícios, séries, cargas, duração) e riscos biomecânicos da sessão.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    execute: (state) => {
      const summary = calculateWorkoutSummary(state.workout);
      const activeExercise =
        state.workout.exercises.find((e) => e.id === state.workout.activeExerciseId) ??
        state.workout.exercises.find((e) => e.sets.some((s) => !s.completed)) ??
        state.workout.exercises[0] ??
        null;
      const limitations = getActiveMemories(state, {
        category: 'limitacao',
        includeNeedsFollowUp: true,
      }).map((m) => m.content);
      const sessionRisks = scanSessionBiomechanicalRisks(state.workout.exercises, limitations);

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Treino consultado',
          summary: `Treino "${state.workout.title}" (${state.workout.durationMin} min, ativo: ${activeExercise?.name ?? 'nenhum'}).`,
          data: {
            title: state.workout.title,
            focus: state.workout.focus,
            objective: state.workout.objective,
            status: state.workout.status,
            durationMin: state.workout.durationMin,
            baseDurationMin: state.workout.baseDurationMin,
            gymEnvironment: state.settings.gymEnvironment,
            activeLimitations: limitations,
            sessionBiomechanicalRisks: sessionRisks,
            activeExercise: activeExercise
              ? {
                  id: activeExercise.id,
                  kbId: activeExercise.kbId,
                  name: activeExercise.name,
                  equipment: activeExercise.equipment,
                  nextPendingSet: activeExercise.sets.find((s) => !s.completed) ?? activeExercise.sets[0],
                }
              : null,
            summary,
            exercises: state.workout.exercises.map((ex) => ({
              id: ex.id,
              kbId: ex.kbId,
              name: ex.name,
              muscleGroup: ex.muscleGroup,
              equipment: ex.equipment,
              completedSets: ex.sets.filter((s) => s.completed).length,
              totalSets: ex.sets.length,
              typicalWeightKg: ex.sets[0]?.weightKg ?? 0,
            })),
          },
        },
      };
    },
  },
  {
    name: 'find_exercise_alternatives',
    domain: 'training',
    permission: 'read',
    humanLabel: 'Alternativas verificadas',
    declaration: {
      name: 'find_exercise_alternatives',
      description: 'Busca substitutos compatíveis e checa riscos na sessão inteira frente a equipamento ocupado/dor.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          sourceExerciseName: { type: Type.STRING, description: 'Exercício a substituir (default: ativo).' },
          unavailableEquipment: { type: Type.STRING, description: 'barra, halteres, maquina, cabo, peso_corporal ou banco.' },
          extraLimitation: { type: Type.STRING, description: 'Limitação relatada agora.' },
        },
      },
    },
    execute: (state, args) => {
      const activeEx =
        state.workout.exercises.find((e) => e.id === state.workout.activeExerciseId) ??
        state.workout.exercises.find((e) => e.sets.some((s) => !s.completed)) ??
        state.workout.exercises[0];

      const sourceName = asString(args.sourceExerciseName) ?? activeEx?.name ?? '';
      if (!sourceName) {
        return {
          nextState: state,
          result: { ok: false, summary: 'Nenhum exercício informado', error: 'Informe o exercício.' },
        };
      }

      const matchedInSession = state.workout.exercises.find((ex) =>
        normalizeText(ex.name).includes(normalizeText(sourceName)),
      );
      const currentWeightKg =
        matchedInSession?.sets.find((s) => !s.completed)?.weightKg ??
        matchedInSession?.sets[0]?.weightKg;

      const unavailableRaw = asString(args.unavailableEquipment);
      const unavailableList: EquipmentType[] = [];
      if (unavailableRaw && VALID_EQUIPMENTS.includes(unavailableRaw as EquipmentType)) {
        unavailableList.push(unavailableRaw as EquipmentType);
      }

      const activeLimitations = getActiveMemories(state, {
        category: 'limitacao',
        includeNeedsFollowUp: true,
      }).map((m) => m.content);
      const extraLim = asString(args.extraLimitation);
      if (extraLim) activeLimitations.push(extraLim);

      const lookup = findCompatibleExerciseAlternatives({
        sourceExerciseName: sourceName,
        currentWeightKg,
        objective: state.workout.objective,
        unavailableEquipment: unavailableList,
        limitationsText: activeLimitations,
      });

      const sessionRisks = scanSessionBiomechanicalRisks(
        state.workout.exercises,
        activeLimitations,
      );

      return {
        nextState: state,
        result: {
          ok: lookup.alternatives.length > 0,
          humanLabel: 'Alternativas verificadas',
          summary:
            lookup.alternatives.length > 0
              ? `${lookup.alternatives.length} alternativas para "${sourceName}".`
              : `Nenhuma alternativa compatível para "${sourceName}".`,
          error:
            lookup.alternatives.length === 0
              ? 'Nenhuma alternativa segura disponível na base demonstrativa para essas restrições.'
              : undefined,
          data: {
            sourceExercise: lookup.sourceMatched?.name ?? sourceName,
            activeLimitationFlags: lookup.activeLimitationFlags,
            alternatives: lookup.alternatives,
            sessionBiomechanicalRisks: sessionRisks,
          },
        },
      };
    },
  },
  {
    name: 'adapt_today_workout',
    domain: 'training',
    permission: 'safe_autonomous',
    humanLabel: 'Treino adaptado hoje',
    declaration: {
      name: 'adapt_today_workout',
      description: 'Adapta APENAS o treino de hoje (tempo e/ou troca de exercício). Carga é convertida automaticamente com limites seguros. Não gera XP.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          availableMinutes: { type: Type.NUMBER, description: 'Minutos disponíveis (15 a 120).' },
          replaceExerciseName: { type: Type.STRING, description: 'Exercício atual a trocar.' },
          replacementKbIdOrName: { type: Type.STRING, description: 'kbId ou nome da alternativa.' },
          suggestedWeightKg: { type: Type.NUMBER, description: 'Opcional: ajuste dentro dos limites seguros.' },
        },
      },
    },
    execute: (state, args) => {
      const availableMinutes = asNumber(args.availableMinutes);
      const replacementKbIdOrName = asString(args.replacementKbIdOrName);
      const replaceExerciseName = asString(args.replaceExerciseName) ?? undefined;
      const suggestedWeightKg = asNumber(args.suggestedWeightKg) ?? undefined;

      const activeLimitations = getActiveMemories(state, {
        category: 'limitacao',
        includeNeedsFollowUp: true,
      }).map((m) => m.content);

      let nextWorkout = state.workout;
      const changes: string[] = [];

      if (availableMinutes !== null) {
        if (availableMinutes < 15 || availableMinutes > 120) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Tempo inválido',
              error: 'Informe entre 15 e 120 minutos disponíveis para adaptar o treino de hoje.',
            },
          };
        }
        nextWorkout = adaptWorkoutForMinutes(nextWorkout, availableMinutes);
        changes.push(`duração ajustada para ${nextWorkout.durationMin} min`);
      }

      if (replacementKbIdOrName) {
        const swap = swapWorkoutExercise(nextWorkout, {
          targetExerciseQuery: replaceExerciseName,
          replacementKbIdOrName,
          suggestedWeightKg,
          hasPain: activeLimitations.length > 0,
        });
        if (!swap.ok) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Substituição de exercício recusada',
              error: swap.error,
            },
          };
        }
        nextWorkout = swap.nextWorkout;
        changes.push(
          `"${swap.replacedName}" trocado por "${swap.replacementName}" (${swap.appliedWeightKg ?? 0} kg)`,
        );
      }

      if (changes.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Nenhuma adaptação informada',
            error: 'Informe minutos disponíveis e/ou exercício substituto compatível.',
          },
        };
      }

      // Adaptação operacional NÃO concede XP (evita XP farming ao repetir adaptações!)
      const summary = `Sessão de hoje adaptada: ${changes.join(' e ')}.`;
      const nextState = appendDecisionAudit(
        { ...state, workout: nextWorkout },
        {
          toolName: 'adapt_today_workout',
          humanLabel: 'Treino adaptado hoje',
          summary,
          ok: true,
          timestamp: new Date().toISOString(),
          xpAwarded: 0,
        },
      );

      // Checa o RESTANTE da sessão quanto a riscos biomecânicos (ex: Desenvolvimento com halteres sob dor no ombro!)
      const remainingRisks = scanSessionBiomechanicalRisks(
        nextWorkout.exercises,
        activeLimitations,
      );

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: 'Treino adaptado hoje',
          summary,
          xpAwarded: 0,
          data: {
            durationMin: nextWorkout.durationMin,
            baseDurationMin: nextWorkout.baseDurationMin,
            status: nextWorkout.status,
            otherRiskyExercisesInSession: remainingRisks,
            exercises: nextWorkout.exercises.map((e) => ({
              name: e.name,
              sets: e.sets.length,
              weightKg: e.sets[0]?.weightKg ?? 0,
            })),
          },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: NUTRITION
  // =========================================================================
  {
    name: 'get_nutrition_plan',
    domain: 'nutrition',
    permission: 'read',
    humanLabel: 'Dieta consultada',
    declaration: {
      name: 'get_nutrition_plan',
      description: 'Lê plano alimentar oficial (refeições, alimentos, gramas), consumo de hoje, metas e restrições.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche, jantar ou pos_treino.' },
        },
      },
    },
    execute: (state, args) => {
      const cat = asString(args.mealCategory) as MealCategory | null;
      const summary = calculateNutritionSummary(state);
      const slots = cat
        ? state.dietPlan.slots.filter((s) => s.category === cat)
        : state.dietPlan.slots;
      const restrictions = getActiveMemories(state, { category: 'restricao' }).map((m) => m.content);

      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Dieta consultada',
          summary: `Dieta consultada (${summary.calories}/${state.settings.dailyCalories} kcal hoje).`,
          data: {
            sourceLabel: state.dietPlan.sourceLabel,
            dailyGoals: {
              calories: state.settings.dailyCalories,
              proteinGrams: state.settings.proteinGrams,
              carbsGrams: state.settings.carbsGrams,
              fatGrams: state.settings.fatGrams,
              waterMl: state.settings.waterMl,
            },
            consumedToday: summary,
            activeRestrictions: restrictions,
            officialPlanSlots: slots,
            loggedMealsToday: state.meals.filter((m) => m.date === state.activeDate),
          },
        },
      };
    },
  },
  {
    name: 'calculate_food_substitution',
    domain: 'nutrition',
    permission: 'read',
    humanLabel: 'Equivalência calculada',
    declaration: {
      name: 'calculate_food_substitution',
      description: 'Calcula troca nutricional usando SEMPRE os gramas oficiais do plano do usuário (quando presente no plano). Retorna deltas reais de kcal/macros. NÃO altera a dieta.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          originalFood: { type: Type.STRING, description: 'Alimento do plano (ex: arroz branco cozido).' },
          substituteFood: { type: Type.STRING, description: 'Substituto (ex: polenta cozida).' },
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche ou jantar.' },
          offPlanGrams: { type: Type.NUMBER, description: 'Somente se o alimento NÃO existir no plano oficial.' },
        },
        required: ['originalFood', 'substituteFood'],
      },
    },
    execute: (state, args) => {
      const originalFood = asString(args.originalFood);
      const substituteFood = asString(args.substituteFood);
      if (!originalFood || !substituteFood) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Parâmetros insuficientes',
            error: 'Informe alimento original e substituto.',
          },
        };
      }

      // AUTORIDADE DO APP: Busca SEMPRE os gramas oficiais no plano alimentar antes de aceitar qualquer número do modelo!
      const mealCat = asString(args.mealCategory);
      const orderedSlots = mealCat
        ? [
            ...state.dietPlan.slots.filter((s) => s.category === mealCat),
            ...state.dietPlan.slots.filter((s) => s.category !== mealCat),
          ]
        : state.dietPlan.slots;

      const canonicalFood = lookupFoodInTable(originalFood);
      let officialItem: { name: string; grams: number; slotCategory: MealCategory } | null = null;
      for (const slot of orderedSlots) {
        const found = slot.items.find(
          (item) =>
            normalizeText(item.name).includes(normalizeText(originalFood)) ||
            normalizeText(originalFood).includes(normalizeText(item.name)) ||
            (canonicalFood && item.foodKey === canonicalFood.key),
        );
        if (found) {
          officialItem = { name: found.name, grams: found.grams, slotCategory: slot.category };
          break;
        }
      }

      const modelProvidedGrams = asNumber(args.originalGrams) ?? asNumber(args.offPlanGrams);
      const authoritativeGrams = officialItem ? officialItem.grams : modelProvidedGrams;
      const sourceOfGrams = officialItem ? 'official_diet_plan' : 'off_plan_parameter';

      if (authoritativeGrams === null || authoritativeGrams <= 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Quantidade original não encontrada',
            error: `Não encontrei "${originalFood}" no plano oficial. Informe offPlanGrams se for item fora do plano.`,
          },
        };
      }

      const lactoseRestricted = getActiveMemories(state, { category: 'restricao' }).some((m) =>
        normalizeText(m.content).includes('lactose'),
      );

      const calc = calculateFoodSubstitution({
        originalFoodQuery: officialItem?.name ?? originalFood,
        originalGrams: authoritativeGrams,
        substituteFoodQuery: substituteFood,
        lactoseRestricted,
      });

      return {
        nextState: state,
        result: {
          ok: calc.ok,
          humanLabel: 'Equivalência calculada',
          summary:
            calc.ok && calc.original && calc.substitute
              ? `${calc.original.grams}g de ${calc.original.name} -> ~${calc.substitute.grams}g de ${calc.substitute.name}. ${calc.honestEquivalenceNote ?? ''}`
              : calc.error ?? 'Não foi possível calcular a substituição.',
          error: calc.error,
          data: {
            ...calc,
            sourceOfGrams,
            officialSlotCategory: officialItem?.slotCategory,
            ...(officialItem &&
            modelProvidedGrams !== null &&
            Math.round(modelProvidedGrams) !== officialItem.grams
              ? {
                  ignoredModelGrams: modelProvidedGrams,
                  authorityNote: `O aplicativo usou os ${officialItem.grams}g oficiais do plano (ignorando ${modelProvidedGrams}g enviados pelo modelo).`,
                }
              : {}),
          },
        },
      };
    },
  },
  {
    name: 'log_daily_intake',
    domain: 'nutrition',
    permission: 'safe_autonomous',
    humanLabel: 'Consumo registrado',
    declaration: {
      name: 'log_daily_intake',
      description: 'Registra água ou refeição realmente consumida hoje no diário (NUNCA altera dieta oficial).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          waterMl: { type: Type.NUMBER, description: 'Água em ml (50 a 3000).' },
          mealName: { type: Type.STRING, description: 'Descrição da refeição consumida.' },
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche, jantar ou pos_treino.' },
          calories: { type: Type.NUMBER, description: 'Calorias (0 a 3500).' },
          proteinGrams: { type: Type.NUMBER, description: 'Proteína em g.' },
          carbsGrams: { type: Type.NUMBER, description: 'Carboidratos em g.' },
          fatGrams: { type: Type.NUMBER, description: 'Gorduras em g.' },
          isTemporarySubstitution: { type: Type.BOOLEAN, description: 'true se substituição pontual.' },
        },
      },
    },
    execute: (state, args) => {
      const waterMl = asNumber(args.waterMl);
      const mealName = asString(args.mealName);
      let working = state;
      const parts: string[] = [];
      let totalXp = 0;

      if (waterMl !== null) {
        if (waterMl <= 0 || waterMl > 3000) {
          return {
            nextState: state,
            result: { ok: false, summary: 'Volume de água inválido', error: 'Informe entre 1 e 3000 ml por registro.' },
          };
        }
        const curr = working.waterByDate[working.activeDate] ?? 0;
        const nextWater = Math.min(12000, Math.round(curr + waterMl));
        working = {
          ...working,
          waterByDate: { ...working.waterByDate, [working.activeDate]: nextWater },
        };
        const xpRes = awardIdempotentXp(working, `water:${working.activeDate}`, 5, working.activeDate);
        working = xpRes.nextState;
        totalXp += xpRes.appliedDelta;
        parts.push(`+${Math.round(waterMl)} ml de água (${nextWater} ml hoje)`);
      }

      if (mealName) {
        const cal = asNumber(args.calories);
        if (cal === null || cal < 0 || cal > 3500) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Calorias inválidas',
              error: 'Calorias da refeição devem estar entre 0 e 3500 kcal.',
            },
          };
        }
        const catRaw = asString(args.mealCategory) as MealCategory | null;
        const category: MealCategory =
          catRaw && VALID_MEAL_CATEGORIES.includes(catRaw) ? catRaw : 'lanche';

        const now = new Date();
        const entry: MealEntry = {
          id: generateDeterministicId('meal'),
          date: working.activeDate,
          time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          name: mealName,
          category,
          calories: Math.round(cal),
          proteinGrams: Math.max(0, Math.min(250, Math.round(asNumber(args.proteinGrams) ?? 0))),
          carbsGrams: Math.max(0, Math.min(400, Math.round(asNumber(args.carbsGrams) ?? 0))),
          fatGrams: Math.max(0, Math.min(200, Math.round(asNumber(args.fatGrams) ?? 0))),
          source: 'guto',
          isTemporarySubstitution: Boolean(args.isTemporarySubstitution),
        };
        working = { ...working, meals: [...working.meals, entry] };
        const xpRes = awardIdempotentXp(
          working,
          `meal:${working.activeDate}:${category}`,
          10,
          working.activeDate,
        );
        working = xpRes.nextState;
        totalXp += xpRes.appliedDelta;
        parts.push(`refeição "${entry.name}" (${entry.calories} kcal)`);
      }

      if (parts.length === 0) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Nenhum consumo informado',
            error: 'Informe água ou refeição válida.',
          },
        };
      }

      const summary = `Registrado hoje: ${parts.join(' e ')}.`;
      working = appendDecisionAudit(working, {
        toolName: 'log_daily_intake',
        humanLabel: 'Consumo registrado',
        summary,
        ok: true,
        timestamp: new Date().toISOString(),
        xpAwarded: totalXp,
      });

      return {
        nextState: working,
        result: {
          ok: true,
          humanLabel: 'Consumo registrado',
          summary,
          xpAwarded: totalXp,
          data: { nutritionSummary: calculateNutritionSummary(working) },
        },
      };
    },
  },
  {
    name: 'propose_official_diet_change',
    domain: 'nutrition',
    permission: 'requires_consent',
    humanLabel: 'Proposta de alteração na dieta',
    declaration: {
      name: 'propose_official_diet_change',
      description: 'Cria Card de Confirmação para trocar PERMANENTEMENTE um item do plano oficial. Os gramas substitutos são calculados e validados pelo aplicativo.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mealCategory: { type: Type.STRING, description: 'cafe, almoco, lanche ou jantar.' },
          originalFood: { type: Type.STRING, description: 'Alimento atual na dieta oficial.' },
          substituteFood: { type: Type.STRING, description: 'Novo alimento da tabela.' },
          substituteGrams: { type: Type.NUMBER, description: 'Opcional: se informado, passa por validação fisiológica estrita.' },
        },
        required: ['mealCategory', 'originalFood', 'substituteFood'],
      },
    },
    execute: (state, args) => {
      const mealCategory = asString(args.mealCategory) as MealCategory | null;
      const originalFood = asString(args.originalFood);
      const substituteFood = asString(args.substituteFood);
      const explicitGrams = asNumber(args.substituteGrams);

      if (!mealCategory || !VALID_MEAL_CATEGORIES.includes(mealCategory) || !originalFood || !substituteFood) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta alimentar inválida',
            error: 'Informe refeição oficial, alimento original e substituto.',
          },
        };
      }

      const slot = state.dietPlan.slots.find((s) => s.category === mealCategory);
      const canonicalOrig = lookupFoodInTable(originalFood);
      const originalItem = slot?.items.find(
        (item) =>
          normalizeText(item.name).includes(normalizeText(originalFood)) ||
          normalizeText(originalFood).includes(normalizeText(item.name)) ||
          (canonicalOrig && item.foodKey === canonicalOrig.key),
      );
      if (!originalItem) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Alimento não encontrado no plano',
            error: `"${originalFood}" não foi encontrado no slot ${mealCategory} da dieta oficial.`,
          },
        };
      }

      const subRecord = lookupFoodInTable(substituteFood);
      if (!subRecord) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Substituto desconhecido',
            error: `Alimento "${substituteFood}" não existe na tabela nutricional demonstrativa.`,
          },
        };
      }

      // Se o modelo tentou informar gramas explícitos (ex: 999g), valida estritamente e rejeita fora da faixa!
      let finalGrams: number;
      let deltaNote = '';
      if (explicitGrams !== null) {
        const subMacros = computeMacrosForGrams(subRecord, explicitGrams);
        const bounds = validateNutritionalPortionBounds({
          originalGrams: originalItem.grams,
          substituteGrams: explicitGrams,
          originalCalories: originalItem.calories,
          substituteCalories: subMacros.calories,
        });
        if (!bounds.ok) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Porção substituta fora dos limites seguros',
              error: bounds.error,
            },
          };
        }
        finalGrams = Math.round(explicitGrams);
      } else {
        const calc = calculateFoodSubstitution({
          originalFoodQuery: originalItem.name,
          originalGrams: originalItem.grams,
          substituteFoodQuery: subRecord.name,
        });
        if (!calc.ok || !calc.substitute) {
          return {
            nextState: state,
            result: {
              ok: false,
              summary: 'Não foi possível calcular equivalência segura',
              error: calc.error ?? 'Equivalência inválida.',
            },
          };
        }
        finalGrams = calc.substitute.grams;
        deltaNote = calc.honestEquivalenceNote ? ` (${calc.honestEquivalenceNote})` : '';
      }

      const nowIso = new Date().toISOString();
      const proposal: PendingProposal = {
        id: generateDeterministicId('prop'),
        type: 'update_official_diet',
        title: `Alterar dieta oficial (${mealCategory})`,
        summary: `Trocar ${originalItem.grams}g de ${originalItem.name} por ${finalGrams}g de ${subRecord.name}`,
        impactDetail: `Altera o plano alimentar base para os próximos dias${deltaNote}. Só será salvo se você confirmar.`,
        payload: {
          mealCategory,
          originalFood: originalItem.name,
          substituteFood: subRecord.name,
          substituteGrams: finalGrams,
        },
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...state.proposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `Card pronto: trocar ${originalItem.grams}g de ${originalItem.name} por ${finalGrams}g de ${subRecord.name} no ${mealCategory}.`,
          proposalCreated: proposal,
          data: { proposalId: proposal.id, substituteGrams: finalGrams, requiresUserConfirmation: true },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: META (Weather, Trajectory, XP Protection, Permanent Settings/Memory)
  // =========================================================================
  {
    name: 'get_local_weather',
    domain: 'meta',
    permission: 'read',
    humanLabel: 'Clima consultado',
    declaration: {
      name: 'get_local_weather',
      description: 'Consulta clima real (Open-Meteo) da cidade calibrada para segurança de deslocamento/treino.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    execute: (state, _args, runtime) => {
      const city = state.activation.calibration.city?.trim() || '';
      const weather = runtime?.liveWeather;
      if (!weather || !weather.available) {
        return {
          nextState: state,
          result: {
            ok: false,
            humanLabel: 'Clima indisponível',
            summary: weather?.reason ?? `Não consegui consultar o clima real${city ? ` para ${city}` : ''} agora.`,
            error: weather?.reason ?? 'Serviço meteorológico indisponível.',
            data: { available: false, city },
          },
        };
      }
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Clima consultado',
          summary: `${weather.city}: ${weather.conditionLabel ?? 'ok'}, ${weather.temperatureC ?? '?'}°C, chuva ${weather.precipitationMmToday ?? 0} mm, vento ${weather.windKmh ?? 0} km/h.${weather.isHazardous ? ` Alerta: ${weather.hazardSummary}.` : ''}`,
          data: { ...weather },
        },
      };
    },
  },
  {
    name: 'get_dupla_trajectory',
    domain: 'meta',
    permission: 'read',
    humanLabel: 'Trajetória consultada',
    declaration: {
      name: 'get_dupla_trajectory',
      description: 'Consulta Pacto, reserva de XP, proteção de XP, estágio (Baby/Teen/Adult/Supreme) e sequência.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    execute: (state) => {
      const stage = calculateEvolutionStage(state.xpTotal);
      const streak = calculateStreakDays(state.xpByDate, state.activeDate);
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Trajetória consultada',
          summary: `Estágio ${stage.label}, ${state.xpTotal} XP, sequência ${streak} dias.`,
          data: {
            pacto: state.pacto,
            xpReserve: state.xpTotal,
            xpToday: state.xpByDate[state.activeDate] ?? 0,
            xpProtection: state.xpProtection,
            stage,
            streakDays: streak,
            validatedWorkoutsCount: state.validatedWorkoutDates.length,
          },
        },
      };
    },
  },
  {
    name: 'set_xp_protection',
    domain: 'meta',
    permission: 'safe_autonomous',
    humanLabel: 'Proteção de XP',
    declaration: {
      name: 'set_xp_protection',
      description: 'Ativa ou encerra Proteção de XP diante de impossibilidade real (lesão, doença, viagem emergencial).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          active: { type: Type.BOOLEAN, description: 'true ativa; false encerra.' },
          reason: { type: Type.STRING, description: 'Motivo contextual.' },
        },
        required: ['active'],
      },
    },
    execute: (state, args) => {
      const active = Boolean(args.active);
      const reason = asString(args.reason) ?? (active ? 'Impossibilidade real avaliada pela Dupla' : undefined);
      const nowIso = new Date().toISOString();

      const nextState = appendDecisionAudit(
        {
          ...state,
          xpProtection: active
            ? { active: true, reason, activatedAt: nowIso, activatedBy: 'guto' }
            : { active: false },
        },
        {
          toolName: 'set_xp_protection',
          humanLabel: active ? 'Proteção de XP ativada' : 'Proteção de XP encerrada',
          summary: active ? `Reserva protegida (${reason}).` : 'Proteção encerrada.',
          ok: true,
          timestamp: nowIso,
        },
      );

      return {
        nextState,
        result: {
          ok: true,
          humanLabel: active ? 'Proteção de XP ativada' : 'Proteção de XP encerrada',
          summary: active ? `Proteção de XP ativada: ${reason}.` : 'Proteção de XP encerrada.',
          data: { xpProtection: nextState.xpProtection },
        },
      };
    },
  },
  {
    name: 'propose_permanent_memory_or_setting',
    domain: 'meta',
    permission: 'requires_consent',
    humanLabel: 'Proposta permanente',
    declaration: {
      name: 'propose_permanent_memory_or_setting',
      description: 'Cria Card de Confirmação para memória permanente (nova academia, restrição) ou metas diárias.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING, description: 'memory ou settings.' },
          title: { type: Type.STRING, description: 'Título curto.' },
          summary: { type: Type.STRING, description: 'O que muda permanentemente.' },
          memoryCategory: { type: Type.STRING, description: 'ambiente, restricao, preferencia, objetivo ou rotina.' },
          content: { type: Type.STRING, description: 'Conteúdo da memória.' },
          supersedesQuery: { type: Type.STRING, description: 'Memória antiga a substituir.' },
          dailyCalories: { type: Type.NUMBER, description: 'Meta kcal (1000-6500).' },
          proteinGrams: { type: Type.NUMBER, description: 'Meta proteína g (40-400).' },
          waterMl: { type: Type.NUMBER, description: 'Meta água ml (1000-8000).' },
          gymEnvironment: { type: Type.STRING, description: 'Novo local de treino.' },
        },
        required: ['kind', 'title', 'summary'],
      },
    },
    execute: (state, args) => {
      const kind = asString(args.kind);
      const title = asString(args.title);
      const summary = asString(args.summary);
      if (!title || !summary || (kind !== 'memory' && kind !== 'settings')) {
        return {
          nextState: state,
          result: {
            ok: false,
            summary: 'Proposta permanente inválida',
            error: 'Informe kind ("memory" ou "settings"), title e summary.',
          },
        };
      }

      const nowIso = new Date().toISOString();
      const proposal: PendingProposal = {
        id: generateDeterministicId('prop'),
        type: kind === 'memory' ? 'save_permanent_memory' : 'update_settings',
        title,
        summary,
        impactDetail: 'Mudança permanente no perfil da Dupla. Só passa a valer se você confirmar.',
        payload:
          kind === 'memory'
            ? {
                category: asString(args.memoryCategory) ?? 'ambiente',
                content: asString(args.content) ?? summary,
                supersedesQuery: asString(args.supersedesQuery) ?? undefined,
              }
            : {
                dailyCalories: asNumber(args.dailyCalories) ?? undefined,
                proteinGrams: asNumber(args.proteinGrams) ?? undefined,
                waterMl: asNumber(args.waterMl) ?? undefined,
                gymEnvironment: asString(args.gymEnvironment) ?? undefined,
              },
        status: 'pending',
        createdAt: nowIso,
      };

      return {
        nextState: { ...state, proposals: [proposal, ...state.proposals] },
        result: {
          ok: true,
          humanLabel: 'Aguardando confirmação',
          summary: `Card de confirmação preparado: ${title}.`,
          proposalCreated: proposal,
          data: { proposalId: proposal.id, requiresUserConfirmation: true },
        },
      };
    },
  },

  // =========================================================================
  // DOMAIN: PROACTIVE (Mounted ONLY during unified proactive turns)
  // =========================================================================
  {
    name: 'stay_silent',
    domain: 'proactive',
    permission: 'read',
    humanLabel: 'Silêncio intencional',
    declaration: {
      name: 'stay_silent',
      description: 'Escolha explícita de permanecer em silêncio em uma avaliação proativa quando falar agora não ajuda.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          reason: { type: Type.STRING, description: 'Motivo curto do silêncio.' },
        },
        required: ['reason'],
      },
    },
    execute: (state, args) => {
      const reason = asString(args.reason) ?? 'Melhor não interromper agora.';
      return {
        nextState: state,
        result: {
          ok: true,
          humanLabel: 'Silêncio intencional',
          summary: reason,
          data: { staySilent: true, reason },
        },
      };
    },
  },
];

export const GUTO_FUNCTION_DECLARATIONS: FunctionDeclaration[] = GUTO_CAPABILITIES.filter(
  (cap) => cap.domain !== 'proactive',
).map((cap) => cap.declaration);

/**
 * Seleção progressiva de domínios (reduz ~40–55% dos tokens de schema por chamada)
 * SEM jamais bloquear pedidos transversais: auto-monta domínios relevantes no round 1
 * e sempre mantém `unlock_capabilities` montada para descoberta autônoma pelo modelo.
 */
export function inferInitialDomainsForTurn(params: {
  userMessage: string;
  activeTab?: AppTab;
  mode?: 'chat' | 'proactive';
  proactiveTriggerKinds?: string[];
}): Set<CapabilityDomain> {
  const domains = new Set<CapabilityDomain>(['core']);

  if (params.mode === 'proactive') {
    domains.add('proactive');
    const kinds = params.proactiveTriggerKinds ?? [];
    if (
      kinds.includes('injury_vs_workout') ||
      kinds.includes('upcoming_travel') ||
      kinds.includes('severe_weather') ||
      kinds.includes('memory_followup')
    ) {
      domains.add('training');
    }
    if (kinds.includes('upcoming_travel') || kinds.includes('severe_weather')) {
      domains.add('meta');
    }
    return domains;
  }

  if (params.activeTab === 'missao') domains.add('training');
  if (params.activeTab === 'dieta') domains.add('nutrition');
  if (params.activeTab === 'evoluir') domains.add('meta');

  const norm = normalizeText(params.userMessage);
  if (
    /\b(trein|exercic|supin|remad|desenvolv|puxad|seri|carg|peso|kg\b|halter|barr|maquin|aparelh|academi|ombr|joelh|lombar|punh|dor\b|doendo|minut|tempo|cansad|fadig|recuper|flexao|agach|peito|costa)/.test(
      norm,
    )
  ) {
    domains.add('training');
  }
  if (
    /\b(diet|aliment|comi|comer|comid|refeic|almoc|jant|cafe|lanch|arroz|feija|frang|tilap|peix|ovo|polent|batat|avei|pao|whey|macarr|mandioc|carbo|protein|calori|kcal|agua|hidrat|lactos|substitu|troc.*com|patinh|carne|banan|brocol)/.test(
      norm,
    )
  ) {
    domains.add('nutrition');
  }
  if (
    /\b(clima|tempo\s+la\s+fora|chuv|tempest|vent|calor|frio|xp\b|estagi|evolu|pacto|protec|meta|calibr|mudei\s+de\s+academi|permanent|restric)/.test(
      norm,
    )
  ) {
    domains.add('meta');
  }

  return domains;
}

export function getFunctionDeclarationsForDomains(
  domains: Set<CapabilityDomain>,
): FunctionDeclaration[] {
  return GUTO_CAPABILITIES.filter((cap) => domains.has(cap.domain)).map((cap) => cap.declaration);
}

export function executeGutoCapability(
  state: GutoState,
  toolName: string,
  rawArgs: Record<string, unknown>,
  runtime?: CapabilityRuntimeContext,
): { nextState: GutoState; result: ToolExecutionResult } {
  const capability = GUTO_CAPABILITIES.find((c) => c.name === toolName);
  if (!capability) {
    return {
      nextState: state,
      result: {
        ok: false,
        summary: `Capacidade inexistente: ${toolName}`,
        error: `A capacidade "${toolName}" não existe no registro do GUTO.`,
      },
    };
  }

  // Guardião determinístico de recusa explícita do usuário (impede atropelar "não altera/não mexe")
  if (runtime?.mode !== 'proactive') {
    const refusalReason = detectExplicitMutationRefusal(runtime?.userMessage, toolName);
    if (refusalReason) {
      return {
        nextState: state,
        result: {
          ok: false,
          humanLabel: 'Alteração bloqueada por recusa do usuário',
          summary: refusalReason,
          error: refusalReason,
        },
      };
    }
  }

  return capability.execute(state, rawArgs ?? {}, runtime);
}
