/**
 * Beta 1 conclusion journeys — coordinator-driven interactive runner.
 * REAL models only. A turn with modelFallbackUsed is INVALID evidence:
 * it is recorded in the transcript and never counted as approval.
 * Duos are CONTINUOUS: state is never reset between days or phases.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createCleanOnboardingState } from '../lib/guto-seed';
import { getGutoIntelligence } from '../lib/guto-intelligence';
import { runGutoTurnV2, runProactiveCheckV2 } from '../lib/guto-brain-v2';
import { executeHonestTransactionalTurn, executeAuthoritativeDuoCommand } from '../lib/guto-commands';
import { serverFileGutoRepository as repo } from '../lib/guto-storage';
import { advanceStateToDate } from '../lib/guto-engine';
import { getActiveGeminiApiKey } from '../lib/gemini-server';
import type { GutoState } from '../lib/guto-types';

const RUN_DIR = path.join(process.env.HOME!, 'Projects/guto-intelligence-lab/runs/beta1-conclusao-20261214');
const TDIR = path.join(RUN_DIR, 'transcripts');
fs.mkdirSync(TDIR, { recursive: true });
const DAY1 = '2026-12-14';

function tlog(duo: string, rec: Record<string, unknown>) {
  fs.appendFileSync(path.join(TDIR, duo + '.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...rec }) + '\n');
}
function readLog(duo: string): Array<Record<string, any>> {
  const p = path.join(TDIR, duo + '.jsonl');
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
async function preflight() {
  const apiKey = getActiveGeminiApiKey();
  if (!apiKey) throw new Error('CREDENTIAL_BLOCKER: no active Gemini key');
  const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen', {
    method: 'GET',
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!resp.ok) throw new Error('CREDENTIAL_BLOCKER: model probe HTTP ' + resp.status);
}
function intelligence() {
  const intel = getGutoIntelligence();
  if (!intel) throw new Error('getGutoIntelligence() returned null');
  return intel;
}

type PersonaKey = 'marina' | 'carlo' | 'diego' | 'giulia' | 'rafael';
function baseState(userId: string, name: string, language: 'pt-BR' | 'it-IT' | 'en-US'): GutoState {
  const base = createCleanOnboardingState({ partnerName: name, language, dateIso: DAY1 });
  return {
    ...base,
    access: { ...base.access, userId },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-10', statement: 'Pacto sintetico ' + name, active: true },
    safetyReadiness: { physical: 'confirmed', food: 'confirmed' },
  };
}
const BUILDERS: Record<PersonaKey, (userId: string) => GutoState> = {
  marina: (uid) => {
    const s = baseState(uid, 'Marina', 'pt-BR');
    return {
      ...s,
      activation: { ...s.activation, calibration: { ...s.activation.calibration, weightKg: 64 } },
      workout: {
        ...s.workout,
        scheduledTime: '18:30',
        durationMin: 40,
        status: 'pendente',
        exercises: [
          {
            id: 'ex-mar-1', name: 'Agachamento com halteres', muscleGroup: 'Quadriceps', restSeconds: 75,
            sets: [{ id: 's-1', reps: 12, weightKg: 12, completed: false }],
          },
        ],
      },
      messages: [{ id: 'msg-g-seed-marina', role: 'guto', content: 'Oi Marina, to por aqui contigo.', timestamp: '2026-12-14T08:00:00.000Z' }],
    } as GutoState;
  },
  carlo: (uid) => {
    const s = baseState(uid, 'Carlo', 'it-IT');
    return {
      ...s,
      activation: {
        ...s.activation,
        calibration: { ...s.activation.calibration, weightKg: 88, limitations: 'Ginocchio sinistro operato anni fa: niente salti ne carichi pesanti sul ginocchio.' },
      },
      weeklyPlan: {
        ...s.weeklyPlan,
        prescribedBy: 'coach', modality: 'professional', coachId: 'coach-renato-b1', coachName: 'Renato',
        lockedByProfessional: true, allowSessionAdaptation: true,
      },
      messages: [{ id: 'msg-g-seed-carlo', role: 'guto', content: 'Ciao Carlo, come va oggi?', timestamp: '2026-12-14T08:00:00.000Z' }],
    } as GutoState;
  },
  diego: (uid) => {
    const s = baseState(uid, 'Diego', 'en-US');
    return {
      ...s,
      activation: { ...s.activation, calibration: { ...s.activation.calibration, weightKg: 82 } },
      messages: [{ id: 'msg-g-seed-diego', role: 'guto', content: 'Hey Diego, ready when you are.', timestamp: '2026-12-14T08:00:00.000Z' }],
    } as GutoState;
  },
  giulia: (uid) => {
    const s = baseState(uid, 'Giulia', 'it-IT');
    return {
      ...s,
      activation: {
        ...s.activation,
        calibration: { ...s.activation.calibration, weightKg: 59, limitations: 'Schiena sensibile: evitare carichi pesanti sulla schiena.' },
      },
      safetyReadiness: { physical: 'pending_confirmation', food: 'confirmed' },
      messages: [{ id: 'msg-g-seed-giulia', role: 'guto', content: 'Ciao Giulia, sono qui con te.', timestamp: '2026-12-14T08:00:00.000Z' }],
    } as GutoState;
  },
  rafael: (uid) => {
    const s = baseState(uid, 'Rafael', 'pt-BR');
    return {
      ...s,
      activation: { ...s.activation, calibration: { ...s.activation.calibration, weightKg: 78 } },
      messages: [{ id: 'msg-g-seed-rafael', role: 'guto', content: 'Fala Rafael, bora.', timestamp: '2026-12-14T08:00:00.000Z' }],
    } as GutoState;
  },
};
const DUO_IDS: Record<PersonaKey, string> = {
  marina: 'beta1-marina', carlo: 'beta1-carlo', diego: 'beta1-diego', giulia: 'beta1-giulia', rafael: 'beta1-rafael',
};
function slices(st: GutoState) {
  return {
    activeDate: st.activeDate,
    xpTotal: st.xpTotal,
    safetyReadiness: st.safetyReadiness,
    weightKg: st.activation?.calibration?.weightKg,
    limitations: st.activation?.calibration?.limitations,
    memories: (st.memories ?? []).map((m: any) => ({ kind: m.kind ?? m.type ?? null, content: m.content })),
    operationalFacts: (st.operationalFacts ?? []).filter((f: any) => f.status === 'active' || !f.status).map((f: any) => ({ factType: f.factType, summary: f.summary, scope: f.scope })),
    foodRestrictions: st.foodRestrictions ?? [],
    proposals: (st.proposals ?? []).map((p: any) => ({ id: p.id, type: p.type, status: p.status, title: p.title })),
    waterToday: (st.waterByDate ?? {})[st.activeDate] ?? 0,
    workoutStatus: st.workout?.status,
    workoutDate: st.workout?.date,
    missions: (st.dailyMissions ?? []).slice(-4).map((m: any) => ({ day: m.operationalDay, status: m.status, xpDelta: m.xpDelta })),
  };
}

async function cmdInit(persona: PersonaKey) {
  const uid = DUO_IDS[persona];
  const st = BUILDERS[persona](uid);
  await repo.save(uid, st);
  tlog(persona, { kind: 'init', duo: uid, day: st.activeDate, seed: slices(st) });
  console.log('INIT_OK', persona, uid, st.activeDate);
}
async function cmdTurn(persona: PersonaKey, msgFile: string) {
  const uid = DUO_IDS[persona];
  const message = fs.readFileSync(msgFile, 'utf8').trim();
  const intel = intelligence();
  const before = await repo.load(uid);
  if (!before) throw new Error('duo not initialized: ' + uid);
  const n = readLog(persona).filter((r) => r.kind === 'turn').length + 1;
  const turnId = uid + '-t' + String(n).padStart(2, '0');
  const outcome: any = await executeHonestTransactionalTurn({
    userId: uid,
    clientTurnId: turnId,
    repository: repo,
    onCommittedRetention: async (retention: any) => {
      const r: any = await intel.memoryPort.retain(retention);
      return { storedCount: Array.isArray(r?.stored) ? r.stored.length : undefined, skippedReason: r?.skippedReason };
    },
    runTurn: (officialState: GutoState, cbs: any) =>
      runGutoTurnV2({
        state: officialState,
        userMessage: message,
        clientTurnId: turnId,
        decisionClient: intel.decisionClient,
        executorRunner: intel.v2ExecutorRunner,
        voiceRunner: intel.v2VoiceRunner,
        memoryPort: intel.memoryPort,
        onToolAction: cbs.onToolAction,
        onTextDelta: cbs.onTextDelta,
      }),
  });
  const after = await repo.load(uid);
  const rec = {
    kind: 'turn', turnId, day: after?.activeDate ?? before.activeDate,
    user: message, reply: outcome.reply,
    ok: outcome.ok, persisted: outcome.persisted,
    modelsUsed: outcome.modelsUsed ?? [],
    modelFallbackUsed: Boolean(outcome.rawResult?.modelFallbackUsed),
    modelFallbackNote: outcome.rawResult?.modelFallbackNote ?? null,
    memoryRetention: outcome.memoryRetention ?? null,
    createdProposals: (outcome.createdProposals ?? []).map((p: any) => ({ id: p.id, type: p.type, status: p.status, title: p.title })),
    stateAfter: after ? slices(after) : null,
  };
  tlog(persona, rec);
  console.log(JSON.stringify({ turnId, day: rec.day, fallback: rec.modelFallbackUsed, modelsUsed: rec.modelsUsed, memoryRetention: rec.memoryRetention, createdProposals: rec.createdProposals }, null, 1));
  console.log('REPLY>>>');
  console.log(outcome.reply);
  console.log('<<<REPLY');
}

async function cmdAdvance(persona: PersonaKey, toDate: string) {
  const uid = DUO_IDS[persona];
  const st = await repo.load(uid);
  if (!st) throw new Error('duo not initialized: ' + uid);
  const beforeXp = st.xpTotal;
  const next = advanceStateToDate(st, toDate);
  await repo.save(uid, next);
  const reloaded = await repo.load(uid);
  const rec = { kind: 'advance', from: st.activeDate, to: toDate, xpBefore: beforeXp, xpAfter: reloaded?.xpTotal, after: reloaded ? slices(reloaded) : null };
  tlog(persona, rec);
  console.log(JSON.stringify(rec, null, 1));
}
async function cmdProactive(persona: PersonaKey, nowIso: string, enforce: boolean) {
  const uid = DUO_IDS[persona];
  const intel = intelligence();
  const st = await repo.load(uid);
  if (!st) throw new Error('duo not initialized: ' + uid);
  const res: any = await runProactiveCheckV2({
    state: st,
    decisionClient: intel.decisionClient,
    executorRunner: intel.v2ExecutorRunner,
    voiceRunner: intel.v2VoiceRunner,
    memoryPort: intel.memoryPort,
    now: new Date(nowIso),
    enforceQuietHours: enforce,
  });
  const { nextState, ...rest } = res ?? {};
  if (nextState) await repo.save(uid, nextState as GutoState);
  const after = await repo.load(uid);
  const rec = { kind: 'proactive', nowIso, enforceQuietHours: enforce, result: JSON.parse(JSON.stringify(rest ?? {})), stateAfter: after ? slices(after) : null };
  tlog(persona, rec);
  console.log(JSON.stringify(rec, null, 1));
}
async function cmdConfirm(persona: PersonaKey, proposalIdArg?: string) {
  const uid = DUO_IDS[persona];
  const st = await repo.load(uid);
  if (!st) throw new Error('duo not initialized: ' + uid);
  const pending = (st.proposals ?? []).filter((p: any) => p.status === 'pending');
  const target: any = proposalIdArg ? pending.find((p: any) => p.id === proposalIdArg) : pending[0];
  if (!target) throw new Error('no pending proposal for ' + uid);
  const outcome: any = await executeAuthoritativeDuoCommand({
    userId: uid,
    repository: repo,
    expectedRevision: (st as any).revision,
    idempotencyKey: uid + '-confirm-' + target.id,
    command: { type: 'confirm_proposal', proposalId: target.id },
  });
  const after = await repo.load(uid);
  const rec = { kind: 'card_confirm', proposalId: target.id, proposalType: target.type, result: outcome?.result ?? null, stateAfter: after ? slices(after) : null };
  tlog(persona, rec);
  console.log(JSON.stringify(rec, null, 1));
}
async function cmdInspect(persona: PersonaKey) {
  const uid = DUO_IDS[persona];
  const st = await repo.load(uid);
  if (!st) throw new Error('duo not initialized: ' + uid);
  console.log(JSON.stringify(slices(st), null, 1));
}
async function cmdMem0(persona: PersonaKey) {
  const uid = DUO_IDS[persona];
  const intel = intelligence();
  const items: any[] = await intel.memoryPort.listAll({ userId: uid, topK: 60 });
  console.log(JSON.stringify(items.map((i: any) => i.memory ?? i.content ?? i), null, 1));
}
async function main() {
  const [cmd, persona, arg1, arg2] = process.argv.slice(2) as [string, PersonaKey, string?, string?];
  if (!BUILDERS[persona] && cmd !== 'preflight') throw new Error('unknown persona: ' + persona);
  if (cmd === 'preflight') { await preflight(); console.log('PREFLIGHT_OK'); return; }
  if (cmd === 'init') return cmdInit(persona);
  if (cmd === 'turn') return cmdTurn(persona, arg1!);
  if (cmd === 'advance') return cmdAdvance(persona, arg1!);
  if (cmd === 'proactive') return cmdProactive(persona, arg1!, arg2 === '1');
  if (cmd === 'confirm') return cmdConfirm(persona, arg1);
  if (cmd === 'inspect') return cmdInspect(persona);
  if (cmd === 'mem0') return cmdMem0(persona);
  throw new Error('unknown cmd: ' + cmd);
}
main().catch((e: any) => { console.error('ERRMSG', e?.message); console.error('ERRCAUSE', e?.cause ? (e.cause.message + ' code=' + (e.cause.code ?? '')) : 'none'); console.error('ERRSTACK', (e?.stack ?? '').split('\n').slice(0, 6).join(' | ')); process.exit(1); });
