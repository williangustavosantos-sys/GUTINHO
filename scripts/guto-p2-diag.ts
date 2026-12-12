/** P2 diag: chama runProactiveCheckV2 diretamente para a marina e imprime o erro real. */
import { serverFileGutoRepository as repo } from '../lib/guto-storage';
import { getGutoIntelligence } from '../lib/guto-intelligence';
import { runProactiveCheckV2 } from '../lib/guto-brain-v2';

async function main() {
  const state = await repo.load('ruptura-marina');
  if (!state) throw new Error('sem estado');
  const intel = getGutoIntelligence();
  console.log('intelligence?', Boolean(intel), 'decision?', Boolean(intel?.decisionClient), 'voice?', Boolean(intel?.v2VoiceRunner));
  if (!intel?.decisionClient || !intel?.v2VoiceRunner) {
    console.log('SEM INTELIGENCIA NESTE PROCESSO');
    return;
  }
  try {
    const check = await runProactiveCheckV2({
      state,
      decisionClient: intel.decisionClient,
      voiceRunner: intel.v2VoiceRunner,
      memoryPort: intel.memoryPort,
      weather: null,
      now: new Date('2026-12-12T12:00:00Z'),
    });
    console.log('CHECK OK', JSON.stringify({
      contacted: check.contacted,
      triggers: check.triggersEvaluated?.length,
      aiCalls: check.aiCallsCount,
      silence: check.silenceReason?.slice(0, 120),
      msg: check.proactiveMessage?.content?.slice(0, 120),
    }));
    console.log('TRIGGERS', JSON.stringify((check.triggersEvaluated ?? []).map((t) => ({ kind: t.kind, headline: t.headline, detail: (t.detail ?? '').slice(0, 120) })), null, 1));
  } catch (err) {
    console.log('CHECK THREW:', err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 500) : String(err).slice(0, 300));
  }
  setTimeout(() => process.exit(0), 300);
}

main().catch((err) => {
  console.error('DIAG ERROR', err);
  process.exit(1);
});
