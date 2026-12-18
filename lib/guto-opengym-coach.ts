/**
 * Fronteira GUTO -> OpenGym Coach (vendor/opengym-coach — AGPL-3.0,
 * revisão 1160bc003c7f568482331a089dcba18e6a472036, código original SEM
 * modificações; ver vendor/opengym-coach/PROVENANCE.md).
 *
 * Autorização específica do fundador (2026-12-18): copiar, executar e
 * importar os módulos originais do OpenGym, ciente do alerta de risco.
 *
 * O QUE ESTA CAMADA FAZ: traduz os dados do GUTO (catálogo enriquecido,
 * sessão, histórico de feedback) para os formatos que os módulos
 * originais consomem, executa o código original e traduz o resultado de
 * volta. NENHUMA decisão de treino nasce aqui: segurança, equipamento,
 * autoridade profissional e evolução continuam onde sempre estiveram
 * (catálogo, swapWorkoutExercise, closeWeeklyCycle). Os módulos de
 * progressão de CARGA do OpenGym (progression.ts, policies de 1RM de
 * programmes.js) NÃO são importados por esta fronteira — prescrição
 * automática de carga é contratualmente excluída no GUTO.
 *
 * Módulos originais executados por esta fronteira:
 * - exercise-substitutes.js: suggestedSubstitutes + relatedSubstitutes
 *   (ranking de substitutos de suggestExerciseSubstitutes);
 * - active-exercise-swap.js: swapActiveExercise (colocação da troca em
 *   sessão viva — trabalho registrado nunca é reetiquetado);
 * - swap-plan.ts: freeSwapConfig (dose de abertura do substituto);
 * - api/coach/core/validate.js: validateAdapt (validação estrutural
 *   fechada de alterações em sessão viva);
 * - api/coach/core/context.js: muscleLoad (volume/recuperação por
 *   músculo, insumo oficial do fechamento semanal).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  getCatalogById,
  ValidatedExerciseCatalog,
  type CatalogExercise,
} from './guto-exercise-catalog';
import { KB_TO_CATALOG_ID } from './guto-routine-engine-adapter';
import type { GutoState, WeeklyCycleReport } from './guto-types';
// Módulos vendorizados em JS puro (sem tipos) — as exportações usadas são
// envolvidas pelas funções tipadas desta fronteira.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import * as ogSubstitutes from '../vendor/opengym-coach/frontend/src/lib/exercise-substitutes.js';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import * as ogValidate from '../vendor/opengym-coach/api/coach/core/validate.js';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import * as ogContext from '../vendor/opengym-coach/api/coach/core/context.js';

type OgShape = {
  id: string;
  tg: string | null;
  cat: string | null;
  mg: string | null;
  sm: string[];
};

/**
 * Forma que os módulos de substituição do OpenGym consomem. O `id` é o
 * importedExerciseId quando ele existe — é sobre esses ids que as
 * famílias revisadas deles (SUBSTITUTE_FAMILIES) são chaveadas; sem ele,
 * usa-se o id do catálogo (a família não casa, o ranking relacionado
 * continua funcionando por tg/cat).
 */
export function toOpenGymExerciseShape(ex: CatalogExercise): OgShape {
  return {
    id: ex.importedExerciseId ?? ex.id,
    tg: ex.targetMuscle ?? null,
    cat: ex.sourceCategory ?? null,
    mg: ex.muscleGroup,
    sm: ex.secondaryMuscles ?? [],
  };
}

/**
 * Ranking de substitutos pelo algoritmo ORIGINAL do OpenGym: primeiro as
 * famílias revisadas deles (suggestedSubstitutes), depois os relacionados
 * por tipo+músculo (relatedSubstitutes). Recebe os candidatos JÁ
 * filtrados pelo GUTO (mídia, segurança, validação profissional) — a
 * fronteira só ORDENA; quem pode ser prescrito continua decidido pelo
 * GUTO. Retorna [] quando o original não tem base para ordenar (ex.:
 * exercício sem targetMuscle/sourceCategory da fonte) — o chamador usa a
 * ordem determinística anterior nesse caso.
 */
export function rankSubstitutesWithOpenGym(
  original: CatalogExercise,
  candidates: CatalogExercise[],
): CatalogExercise[] {
  const shapes = candidates.map(toOpenGymExerciseShape);
  const origShape = toOpenGymExerciseShape(original);
  const byShape = new Map<OgShape, CatalogExercise>();
  shapes.forEach((s, i) => byShape.set(s, candidates[i]));
  const fam = (ogSubstitutes as any).suggestedSubstitutes(shapes, origShape) as OgShape[];
  const rel = (ogSubstitutes as any).relatedSubstitutes(shapes, origShape) as OgShape[];
  const seen = new Set<string>();
  const out: CatalogExercise[] = [];
  for (const s of [...fam, ...rel]) {
    const ex = byShape.get(s);
    if (ex && !seen.has(ex.id)) {
      seen.add(ex.id);
      out.push(ex);
    }
  }
  return out;
}

// ─── active-exercise-swap.js (carregador de fronteira) ─────────────────────
// O arquivo original importa duas utilidades-folha de módulos de estado
// deles (history.ts/workout-model.ts). A fronteira substitui APENAS as
// duas linhas de import e supre as três funções sobre o formato de
// entrada que ela própria constrói: grupo = sg (blockId do GUTO) e série
// registrada = done. O algoritmo de decisão (swapActiveExercise) executa
// byte a byte como no original — ver PROVENANCE.md.

type OgEntry = {
  id: string;
  sets: Array<{ done: boolean }>;
  sg?: string;
  swapFrom?: string[];
  [key: string]: unknown;
};

function ogSupersetUnits(entries: OgEntry[]): number[][] {
  const units: number[][] = [];
  let i = 0;
  while (i < entries.length) {
    const sg = entries[i]?.sg;
    if (sg) {
      const unit = [i];
      let j = i + 1;
      while (j < entries.length && entries[j]?.sg === sg) {
        unit.push(j);
        j += 1;
      }
      units.push(unit);
      i = j;
    } else {
      units.push([i]);
      i += 1;
    }
  }
  return units;
}

function ogUnitOf(units: number[][], index: number): number[] {
  return units.find((u) => u.includes(index)) ?? [index];
}

function ogHasCompletedWork(row: { done?: boolean } | null | undefined): boolean {
  return Boolean(row && row.done === true);
}

let cachedSwap: { swapActiveExercise: (...args: any[]) => any } | null | undefined;

export function loadOpenGymActiveSwap(): { swapActiveExercise: (...args: any[]) => any } | null {
  if (cachedSwap !== undefined) return cachedSwap;
  try {
    const file = join(
      process.cwd(),
      'vendor/opengym-coach/frontend/src/lib/active-exercise-swap.js',
    );
    let code = readFileSync(file, 'utf8');
    code = code
      .replace(/import\s*\{\s*supersetUnits,\s*unitOf\s*\}\s*from\s*'\.\/history\.ts';?/, '')
      .replace(/import\s*\{\s*hasCompletedWork\s*\}\s*from\s*'\.\/workout-model\.ts';?/, '')
      .replace(/export\s+function\s+swapActiveExercise/, 'function swapActiveExercise');
    if (!code.includes('function swapActiveExercise')) throw new Error('swap nao localizado');
    const factory = new Function(
      'supersetUnits',
      'unitOf',
      'hasCompletedWork',
      `${code}\nreturn { swapActiveExercise };`,
    );
    cachedSwap = factory(ogSupersetUnits, ogUnitOf, ogHasCompletedWork);
  } catch {
    cachedSwap = null;
  }
  return cachedSwap ?? null;
}

export type OpenGymSwapDecision =
  | { kind: 'replaced_in_place'; index: number }
  | { kind: 'inserted_beside'; index: number }
  | { kind: 'needs_confirmation'; grouped: boolean; index: number };

/**
 * Executa a decisão de colocação do swapActiveExercise ORIGINAL sobre a
 * sessão mapeada. NÃO muta as entradas: trabalha sobre cópias e devolve a
 * decisão + as entradas resultantes no formato deles; o chamador
 * (swapWorkoutExercise) reconstrói os WorkoutExercise do GUTO.
 */
export function decideActiveSwapOpenGym(params: {
  entries: OgEntry[];
  index: number;
  replacement: OgEntry;
  loggedConfirmed?: boolean;
  groupDisposition?: 'keep' | 'detach';
}): { decision: OpenGymSwapDecision; entries: OgEntry[] } | null {
  const mod = loadOpenGymActiveSwap();
  if (!mod) return null;
  // O original recebe a SESSAO ({ entries }) e muta as entradas dela.
  const active = {
    entries: params.entries.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s })) })),
    cur: params.index,
  };
  const result = mod.swapActiveExercise(active, params.index, { ...params.replacement }, {
    loggedConfirmed: Boolean(params.loggedConfirmed),
    groupDisposition: params.groupDisposition,
  });
  if (!result) return null;
  if (result.needsConfirmation) {
    return {
      decision: { kind: 'needs_confirmation', grouped: Boolean(result.grouped), index: result.index },
      entries: active.entries,
    };
  }
  return {
    decision: result.inserted
      ? { kind: 'inserted_beside', index: result.index }
      : { kind: 'replaced_in_place', index: result.index },
    entries: active.entries,
  };
}

// ─── swap-plan.ts: freeSwapConfig (carregador de fronteira) ────────────────
// O arquivo original é TypeScript e importa três funções-folha de
// history.ts. A fronteira o transpila em memória (pacote typescript do
// próprio repo) e supre as folhas sobre os dados do GUTO:
// - pickedExerciseConfig: a abertura PRÓPRIA do substituto, provida pelo
//   chamador via setOpenGymStartConfigProvider (defaults do catálogo/KB);
// - modeOf: 'time' quando a configuração carrega sec (isométrico/tempo),
//   senão 'reps' — o freeSwapConfig só transfere dose entre modos iguais
//   de reps/tempo, que é o domínio das trocas de força do GUTO;
// - isPerSide: a configuração carrega perSide quando o exercício é
//   unilateral (marcador do chamador); sem marcador, false.
// Se o pacote typescript não estiver disponível no runtime, o carregador
// devolve null e o chamador usa a construção de dose restante documentada
// em swapWorkoutExercise — a decisão de COLOCAÇÃO (swapActiveExercise)
// não depende desta função.

let startConfigProvider: ((id: string) => Record<string, unknown>) | null = null;

export function setOpenGymStartConfigProvider(
  fn: ((id: string) => Record<string, unknown>) | null,
): void {
  startConfigProvider = fn;
}

let cachedFreeSwap: ((slot: any, id: string, S?: any) => Record<string, unknown>) | null | undefined;

export function loadOpenGymFreeSwapConfig():
  | ((slot: any, id: string, S?: any) => Record<string, unknown>)
  | null {
  if (cachedFreeSwap !== undefined) return cachedFreeSwap;
  try {
    const req = createRequire(join(process.cwd(), 'package.json'));
    const ts = req('typescript');
    const src = readFileSync(
      join(process.cwd(), 'vendor/opengym-coach/frontend/src/lib/swap-plan.ts'),
      'utf8',
    );
    const out = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText as string;
    const deps = {
      pickedExerciseConfig: (id: string) => (startConfigProvider ? startConfigProvider(id) : {}),
      modeOf: (cfg: any) => (cfg && (cfg.sec != null || cfg.mode === 'time') ? 'time' : 'reps'),
      isPerSide: (cfg: any) => Boolean(cfg && cfg.perSide === true),
    };
    const mod = { exports: {} as Record<string, unknown> };
    const factory = new Function('module', 'exports', 'require', out);
    factory(mod, mod.exports, (p: string) => {
      if (p.includes('history')) return deps;
      throw new Error(`require inesperado em swap-plan: ${p}`);
    });
    const fn = mod.exports.freeSwapConfig as (
      slot: any,
      id: string,
      S?: any,
    ) => Record<string, unknown>;
    if (typeof fn !== 'function') throw new Error('freeSwapConfig nao localizado');
    cachedFreeSwap = fn;
  } catch {
    cachedFreeSwap = null;
  }
  return cachedFreeSwap;
}

// ─── validate.js: validateAdapt (validação estrutural de alterações) ──────

export type OpenGymAdaptValidation = { ok: boolean; errors: string[] };

/**
 * Roda o validateAdapt ORIGINAL sobre UMA troca de exercício em sessão
 * viva. A fronteira monta a mudança no vocabulário deles — SEM o tipo
 * 'weight' e sem campo de carga: o GUTO nunca aplica alteração de carga
 * por este caminho (a carga da troca segue as regras próprias e já
 * auditadas de swapWorkoutExercise). `ctx.customIds` carrega todos os
 * ids do catálogo oficial: é assim que o validador original reconhece os
 * exercícios do GUTO sem tocar no LIBRARY deles. Equipamento NÃO é
 * delegado a esta validação — continua sob a guarda do GUTO.
 * Retorna null quando chamada para uma entrada totalmente registrada:
 * nesse caso não há "alteração" sobre a entrada (o substituto é INSERIDO
 * ao lado, governado pela confirmação de swapActiveExercise) e o
 * validateAdapt original recusaria qualquer mudança sobre séries
 * registradas — os dois originais se complementam assim.
 */
export function validateSessionSwapOpenGym(params: {
  entries: OgEntry[];
  entryIndex: number;
  toCatalogId: string;
}): OpenGymAdaptValidation | null {
  const entry = params.entries[params.entryIndex];
  if (!entry) return { ok: false, errors: ['entrada inexistente na sessao'] };
  const allLogged = entry.sets.length > 0 && entry.sets.every((s) => s.done);
  if (allLogged) return null;
  const today = {
    entries: params.entries.map((e, i) => ({
      i,
      id: e.id,
      sets: e.sets.map((s) => ({ r: 10, done: s.done })),
    })),
  };
  const customNames: Record<string, string> = {};
  for (const c of ValidatedExerciseCatalog) customNames[c.id] = c.namesByLanguage['pt-BR'];
  const res = (ogValidate as any).validateAdapt(
    {
      summary: 'Substituição de exercício solicitada na sessão.',
      changes: [
        {
          type: 'swap',
          entry: params.entryIndex,
          exId: entry.id,
          to: params.toCatalogId,
          why: 'Substituição solicitada pelo usuário na sessão.',
        },
      ],
    },
    today,
    {
      customIds: ValidatedExerciseCatalog.map((c) => c.id),
      customNames,
    },
  );
  if (!res || typeof res !== 'object') return { ok: false, errors: ['validateAdapt sem retorno'] };
  if (res.ok) return { ok: true, errors: [] };
  return { ok: false, errors: Array.isArray(res.errors) ? res.errors.map(String) : ['validacao recusada'] };
}

// ─── context.js: muscleLoad (volume/recuperação por músculo) ───────────────

export type MuscleRecoveryRow = NonNullable<WeeklyCycleReport['recoveryByMuscle']>[number];

/**
 * Análise de recuperação ORIGINAL (muscleLoad) sobre o histórico do
 * GUTO. O código original resolve o músculo pelo LIBRARY deles ou pelo
 * ponto de extensão `customEx` (bp por exercício) — a fronteira alimenta
 * os dois lados com dados do GUTO: `workouts` vêm do
 * exerciseFeedbackHistory (data + séries concluídas por exercício,
 * resolvido ao catálogo via id direto ou KB_TO_CATALOG_ID) e `customEx`
 * carrega o targetMuscle do catálogo enriquecido de cada exercício.
 * Exercício sem resolução ao catálogo fica fora (cobertura declarada).
 * 'cardiovascular system' é filtrado na fronteira: cardio não é músculo
 * em recuperação na revisão do GUTO.
 */
export function computeMuscleRecoveryOpenGym(
  state: GutoState,
  nowIso: string,
): MuscleRecoveryRow[] | undefined {
  try {
    const byDate = new Map<string, { d: string; entries: Array<{ id: string; sets: Array<{ done: boolean }> }> }>();
    for (const f of state.exerciseFeedbackHistory ?? []) {
      const cat =
        getCatalogById(f.exerciseId) ??
        getCatalogById(KB_TO_CATALOG_ID[f.exerciseId] ?? '');
      if (!cat) continue;
      const day = byDate.get(f.date) ?? { d: f.date, entries: [] };
      day.entries.push({
        id: cat.id,
        sets: (f.sets ?? []).map((s) => ({ done: Boolean(s.completed) })),
      });
      byDate.set(f.date, day);
    }
    if (byDate.size === 0) return undefined;
    const customEx = ValidatedExerciseCatalog.map((c) => ({
      id: c.id,
      bp: c.targetMuscle ?? c.muscleGroup,
    }));
    const rows = (ogContext as any).muscleLoad(
      { workouts: [...byDate.values()], customEx },
      Date.parse(nowIso),
    ) as Array<{
      muscle: string;
      sets7d: number;
      weeklyAvg: number;
      sets72h: number;
      daysSince: number;
    }>;
    const out = rows
      .filter((r) => r.muscle !== 'cardiovascular system')
      .map((r) => ({
        muscle: r.muscle,
        sets7d: r.sets7d,
        weeklyAvg: r.weeklyAvg,
        sets72h: r.sets72h,
        daysSince: r.daysSince,
      }));
    return out.length > 0 ? out : undefined;
  } catch {
    return undefined;
  }
}
