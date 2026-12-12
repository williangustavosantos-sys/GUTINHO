/**
 * Ruptura cont. P2/P3 (2026-12-12): executa o scheduler real
 * (runServerProactiveSweep) no ambiente isolado com o instante injetado —
 * sem tocar no relogio do Mac. Imprime o resumo por Dupla: virada de dia,
 * decisao proativa V2, tentativas/entregas de Web Push e supressoes de
 * fronteira.
 */
import { runServerProactiveSweep } from '../lib/guto-scheduler';

async function main() {
  const nowIso = process.argv[2] ?? new Date().toISOString();
  const summary = await runServerProactiveSweep({
    now: new Date(nowIso),
    enforceQuietHours: false,
  });
  console.log(JSON.stringify({
    ok: summary.ok,
    lockBackend: summary.lockBackend,
    totalDuos: summary.results.length,
    contacted: summary.results.filter((r) => r.decision === 'contacted').length,
    rolledDays: summary.results.filter((r) => r.rolledDayFrom).map((r) => ({ user: r.userId, from: r.rolledDayFrom, to: r.operationalDate })),
    pushAttempted: summary.results.reduce((acc, r) => acc + (r.webPushAttempted ?? 0), 0),
    pushDelivered: summary.results.reduce((acc, r) => acc + (r.webPushDelivered ?? 0), 0),
    results: summary.results.map((r) => ({
      user: r.userId,
      date: r.operationalDate,
      rolledFrom: r.rolledDayFrom ?? null,
      decision: r.decision,
      triggers: r.triggersCount,
      llm: r.llmCalled,
      pushAtt: r.webPushAttempted,
      pushDel: r.webPushDelivered,
      reason: (r.reason ?? '').slice(0, 140),
    })),
  }, null, 1));
  setTimeout(() => process.exit(0), 300);
}

main().catch((err) => {
  console.error('SWEEP ERROR', err);
  process.exit(1);
});
