/** P2: semeia na Dupla ruptura-marina um compromisso hoje (2026-12-12) as 09:30
 * (America/Sao_Paulo) para disparar o gatilho deterministico de compromisso
 * proximo na varredura com now=2026-12-12T12:00:00Z. */
import { serverFileGutoRepository as repo } from '../lib/guto-storage';
import type { GutoState } from '../lib/guto-types';

async function main() {
  const state = await repo.load('ruptura-marina');
  if (!state) throw new Error('marina nao encontrada');
  const commitment = {
    id: 'p2-cmt-final',
    title: 'Consulta médica — levar os exames',
    date: '2026-12-12',
    startTime: '09:05',
    endTime: '09:35',
    category: 'saude',
    priority: 'alta',
    status: 'pendente',
    source: 'guto',
  } as unknown as NonNullable<GutoState['commitments']>[number];
  const next: GutoState = {
    ...state,
    commitments: [...(state.commitments ?? []).filter((c) => c.id !== commitment.id), commitment],
  };
  const saved = await repo.saveWithRevisionCheck('ruptura-marina', next, state.revision);
  console.log('compromisso semeado; revision', state.revision, '->', saved.revision, '| activeDate', saved.activeDate);
  setTimeout(() => process.exit(0), 300);
}

main().catch((err) => {
  console.error('TRIGGER ERROR', err);
  process.exit(1);
});
