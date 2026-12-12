/**
 * Ruptura cont. P2 (2026-12-12): proatividade com app fechado.
 * Parte A: despacho real via sendWebPushToUser para a inscricao da Dupla
 * ruptura-marina (endpoint real fcm.googleapis.com, chaves ECDH reais,
 * token de registro sintetico) — prova servidor -> servico de push.
 * Parte B: revalidacoes de fronteira do despacho (a mesma funcao que o
 * scheduler chama) sobre estados reais do repositorio oficial.
 */
import { serverFileGutoRepository as repo } from '../lib/guto-storage';
import { listPushSubscriptionsForUser, sendWebPushToUser } from '../lib/guto-webpush';
import { revalidateProactiveDispatchAtBoundary } from '../lib/guto-scheduler';
import type { GutoState } from '../lib/guto-types';

const results: Array<{ check: string; ok: boolean; detail: string }> = [];
function check(name: string, ok: boolean, detail: string) {
  results.push({ check: name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
}

async function main() {
  // ---------- Parte A: despacho real ----------
  if (process.argv[2] === 'skipA') {
    console.log('Parte A pulada nesta execucao (evidencia ja capturada na execucao anterior).');
  } else {
  const subsBefore = await listPushSubscriptionsForUser('ruptura-marina');
  check('P2.A existe inscricao push da Dupla de teste', subsBefore.length === 1, `inscricoes=${subsBefore.length} endpoint=${subsBefore[0]?.subscription.endpoint.slice(0, 42)}...`);

  const res = await sendWebPushToUser('ruptura-marina', {
    title: 'GUTO & MARINA',
    body: 'Prova de despacho proativo (ruptura cont. P2).',
    url: '/?tab=guto',
    tag: 'guto-p2-proof',
  });
  console.log('sendWebPushToUser ->', JSON.stringify(res));
  check('P2.A despacho tentado contra o servico de push', res.attempted === 1, `attempted=${res.attempted}`);
  check(
    'P2.A servico de push alcancado (token sintetico rejeitado 404 e inscricao podada, sem erro de transporte)',
    res.delivered === 0 && res.expiredRemoved === 1 && res.errors.length === 0,
    `delivered=${res.delivered} expiredRemoved=${res.expiredRemoved} errors=${JSON.stringify(res.errors)}`,
  );
  const subsAfter = await listPushSubscriptionsForUser('ruptura-marina');
  check('P2.A endpoint morto removido da base de inscricoes', subsAfter.length === 0, `inscricoes depois=${subsAfter.length}`);
  }

  // ---------- Parte B: revalidacao de fronteira ----------
  const loaded = await repo.load('ruptura-marina');
  if (!loaded) throw new Error('ruptura-marina nao encontrada');
  // A Dupla nao tem compromisso ativo vivo; o cenario usa um compromisso
  // sintetico sobre a copia do estado real (a revalidacao e funcao pura).
  const commitment = {
    id: 'p2-cmt-1',
    title: 'Fisioterapia',
    date: loaded.activeDate,
    startTime: '18:00',
    endTime: '19:00',
    category: 'saude',
    priority: 'alta',
    status: 'pendente',
    source: 'guto',
  } as unknown as NonNullable<GutoState['commitments']>[number];
  const state: GutoState = {
    ...loaded,
    commitments: [...(loaded.commitments ?? []), commitment],
  };

  const entry = {
    id: 'p2-outbox-1',
    createdAt: new Date().toISOString(),
    date: state.activeDate,
    title: 'Lembrete',
    body: 'Seu compromisso esta chegando.',
    url: '/?tab=guto',
    tag: 'guto-p2',
    commitmentId: commitment.id,
    triggerKinds: ['commitment_upcoming'],
    delivered: false,
  };
  const persisted: GutoState = {
    ...state,
    proactive: { ...state.proactive, queuedPushOutbox: [entry] },
  };

  const okCase = revalidateProactiveDispatchAtBoundary({ persistedState: persisted, latestState: persisted });
  check('P2.B sem mudanca posterior, despacho permitido', okCase.ok === true, JSON.stringify(okCase));

  const cancelled: GutoState = {
    ...persisted,
    revision: persisted.revision + 1,
    commitments: (persisted.commitments ?? []).map((c) =>
      c.id === commitment.id ? { ...c, status: 'cancelado' as const } : c,
    ),
  };
  const cancelCase = revalidateProactiveDispatchAtBoundary({ persistedState: persisted, latestState: cancelled });
  check('P2.B compromisso cancelado apos a gravacao suprime o push', cancelCase.ok === false && cancelCase.reason === 'commitment_cancelled_after_save', JSON.stringify(cancelCase));

  const resumed: GutoState = {
    ...persisted,
    revision: persisted.revision + 1,
    messages: [
      ...(persisted.messages ?? []),
      { id: 'p2-msg-nova', role: 'user' as const, content: 'Voltei, e ai?', timestamp: new Date().toISOString() },
    ],
  };
  const resumedCase = revalidateProactiveDispatchAtBoundary({ persistedState: persisted, latestState: resumed });
  check('P2.B retorno do usuario ao chat suprime o push', resumedCase.ok === false && resumedCase.reason === 'user_resumed_chat', JSON.stringify(resumedCase));

  const failed = results.filter((r) => !r.ok);
  console.log(`P2 SUMMARY: ${results.length - failed.length}/${results.length} checks PASS`);
  setTimeout(() => process.exit(failed.length > 0 ? 1 : 0), 300);
}

main().catch((err) => {
  console.error('P2 SCRIPT ERROR', err);
  process.exit(1);
});
