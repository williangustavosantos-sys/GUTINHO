/**
 * Prova CLASSE (c) integrada — modelos REAIS + Mem0 REAL + commit real (2026-12-11).
 * Usa a chave free-tier responsiva de guto-backend/.env (BACKUP_2, valor nunca impresso),
 * o decision client CORRIGIDO, os runners Gemini 4 da fabrica, e o Mem0 OSS com
 * PostgreSQL/pgvector local isolado (55433). Estado sintetico.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { createCleanOnboardingState } from '../lib/guto-seed';
import { createGeminiDecisionClient } from '../lib/guto-decision-client';
import { createGemini4ModelRunner } from '../lib/guto-intelligence';
import { createMem0OssMemoryPort } from '../lib/guto-memory-port';
import { runGutoTurnV2 } from '../lib/guto-brain-v2';
import { executeHonestTransactionalTurn } from '../lib/guto-commands';
import { RevisionConflictError, type GutoRepository } from '../lib/guto-storage';
import type { GutoState } from '../lib/guto-types';

function readKey(varName: string): string {
  const text = fs.readFileSync(path.join(os.homedir(), 'GUTOO/guto-backend/.env'), 'utf8');
  const m = text.match(new RegExp(`^${varName}\\s*=\\s*(.+)$`, 'm'));
  if (!m) throw new Error(`key var ${varName} not found`);
  return m[1].trim().replace(/^["']|["']$/g, '');
}

const apiKey = readKey('GEMINI_API_KEY_BACKUP_2');
process.env.GEMINI_API_KEY = apiKey;
process.env.SQL_HOST = '127.0.0.1';
process.env.SQL_PORT = '55433';
process.env.SQL_USER = 'guto_v2';
process.env.SQL_PASSWORD = 'local-test';
process.env.SQL_DB_NAME = 'guto_v2_test';
process.env.GUTO_BRAIN_V2 = '1';

async function main() {
  const out: Record<string, unknown> = {};
  const ai = new GoogleGenAI({ apiKey });
  const decisionClient = createGeminiDecisionClient(apiKey);
  const executorRunner = createGemini4ModelRunner(ai, { models: ['gemini-4-hydrogen', 'gemini-3.5-flash'], thinkingLevel: ThinkingLevel.MEDIUM });
  const voiceRunner = createGemini4ModelRunner(ai, { models: ['gemini-4-hydrogen', 'gemini-3.5-flash'], thinkingLevel: ThinkingLevel.LOW });
  const memoryPort = createMem0OssMemoryPort({});
  out.memory_backend = memoryPort.backendKind;

  const base = createCleanOnboardingState({ partnerName: 'Lucas', language: 'pt-BR', dateIso: '2026-12-11' });
  const state: GutoState = {
    ...base,
    revision: 3,
    access: { ...base.access, userId: 'duo-real-1' },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto', active: true },
    waterByDate: { '2026-12-11': 900 },
  };

  let current = structuredClone(state);
  const repo: GutoRepository = {
    async load(userId: string) {
      return userId === current.access.userId ? structuredClone(current) : null;
    },
    async save(_u: string, s: GutoState) {
      current = structuredClone({ ...s, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async saveWithRevisionCheck(_u: string, s: GutoState, expectedRevision?: number) {
      if (typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
        throw new RevisionConflictError(expectedRevision, structuredClone(current));
      }
      current = structuredClone({ ...s, revision: current.revision + 1 });
      return structuredClone(current);
    },
    async listAllUserIds() {
      return [current.access.userId];
    },
    async migrateLegacySingleFileIfPresent() {
      return { legacyFileFound: false, legacyFilePreserved: true, migratedUserIds: [], skippedUserIds: [], invalidUserIds: [] };
    },
    async migrateLocalSqliteToPostgres() {
      return { postgresConfigured: true, sqlitePreserved: true, migratedUserIds: [], skippedUserIds: [], failedUserIds: [] };
    },
  };

  const t0 = Date.now();
  const outcome = await executeHonestTransactionalTurn({
    userId: 'duo-real-1',
    clientTurnId: 'real-turn-1',
    repository: repo,
    onCommittedRetention: async (retention) => {
      await memoryPort.retain(retention);
      out.retention_executed_post_commit = true;
    },
    runTurn: async (officialState, callbacks) =>
      runGutoTurnV2({
        state: officialState,
        userMessage: 'Acabei de tomar 500 ml de água. E anota aí: eu prefiro treinar de manhã cedo, antes do trabalho.',
        clientTurnId: 'real-turn-1',
        decisionClient,
        executorRunner,
        voiceRunner,
        memoryPort,
        onTextDelta: callbacks.onTextDelta,
      }),
  });

  out.turn_latency_ms = Date.now() - t0;
  out.persisted = outcome.persisted;
  out.reply = outcome.reply;
  out.modelsUsed = outcome.modelsUsed;
  out.water_after = outcome.state.waterByDate?.['2026-12-11'];
  const raw = outcome.rawResult as unknown as { modelFallbackUsed?: boolean; pendingMemoryRetention?: unknown };
  out.modelFallbackUsed = raw?.modelFallbackUsed;
  out.pending_retention_present = Boolean(raw?.pendingMemoryRetention);

  // Recall via NOVA instancia do port (prova persistencia real no PG via embedder real)
  const port2 = createMem0OssMemoryPort({});
  const recalled = await port2.recall({
    userId: 'duo-real-1',
    query: 'Que horas ele prefere treinar?',
    topK: 6,
  });
  out.recalled_after_restart = recalled.map((r) => ({ text: r.text, source: r.provenance.source }));
  console.log(JSON.stringify(out, null, 1));
}

main().catch((e) => {
  console.error('REAL_TURN_FAILED', e instanceof Error ? e.message.slice(0, 400) : String(e).slice(0, 400));
  process.exit(1);
});
