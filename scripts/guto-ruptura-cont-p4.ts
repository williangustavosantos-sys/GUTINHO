/**
 * Ruptura cont. P4 (2026-12-12): migracao da memoria legada para o Mem0.
 * Constroi uma Dupla legada REPRESENTATIVA no formato real da memoria legada
 * do projeto (state.memories + cognitiveMap.learnings + livingProfileSummary,
 * incluindo correcao superseded, fato resolvido e hipotese nao consolidada —
 * que NAO podem migrar), executa migrateLegacyDuoMemoriesToMem0 e prova:
 * zero perda fato a fato, recall com a bridge DESLIGADA (GUTO_MEM0_LEGACY_BRIDGE=0)
 * e o ponto de corte executado para esta Dupla (fonte oficial passa a ser so o Mem0).
 */
import { serverFileGutoRepository as repo } from '../lib/guto-storage';
import { createCleanOnboardingState } from '../lib/guto-seed';
import {
  createMem0OssMemoryPort,
  extractLegacyDuoMemories,
  migrateLegacyDuoMemoriesToMem0,
} from '../lib/guto-memory-port';
import type { GutoState, MemoryEntry, CognitiveLearning } from '../lib/guto-types';

const UID = 'ruptura-legado-1';
const results: Array<{ check: string; ok: boolean; detail: string }> = [];
function check(name: string, ok: boolean, detail: string) {
  results.push({ check: name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
}

const MEMORIES: MemoryEntry[] = [
  { id: 'leg-mem-1', category: 'rotina', scope: 'permanent', status: 'active', content: 'Trabalha como enfermeira em turnos de 12 horas no Hospital Santa Clara.', createdAt: '2026-11-20T10:00:00.000Z', pinned: false, source: 'manual' },
  { id: 'leg-mem-2', category: 'preferencia', scope: 'permanent', status: 'active', content: 'Prefere treinar de manhã cedo, antes do turno no hospital.', createdAt: '2026-11-21T09:00:00.000Z', pinned: true, source: 'guto' },
  { id: 'leg-mem-3', category: 'acontecimento', scope: 'permanent', status: 'superseded', content: 'Mora em Campinas com a irmã.', createdAt: '2026-10-02T09:00:00.000Z', supersededById: 'leg-mem-4', pinned: false, source: 'manual' },
  { id: 'leg-mem-4', category: 'acontecimento', scope: 'permanent', status: 'active', content: 'Mudou-se para Santos em novembro de 2026 e mora sozinha.', createdAt: '2026-11-25T09:00:00.000Z', pinned: false, source: 'manual' },
  { id: 'leg-mem-5', category: 'restricao', scope: 'permanent', status: 'active', content: 'Não come frutos do mar por alergia confirmada a camarão.', createdAt: '2026-11-22T09:00:00.000Z', pinned: false, source: 'guto' },
  { id: 'leg-mem-6', category: 'ambiente', scope: 'temporary', status: 'active', content: 'Está hospedada na casa da mãe em Santos até 20 de dezembro de 2026.', createdAt: '2026-12-05T09:00:00.000Z', expiresAt: '2026-12-20', pinned: false, source: 'guto' },
  { id: 'leg-mem-7', category: 'objetivo', scope: 'permanent', status: 'resolved', content: 'Queria voltar a correr 5 km sem dor no joelho.', createdAt: '2026-09-15T09:00:00.000Z', resolvedAt: '2026-11-30T09:00:00.000Z', pinned: false, source: 'manual' },
];

const LEARNINGS: CognitiveLearning[] = [
  { id: 'leg-cog-1', domain: 'training', statement: 'Rende melhor em treinos curtos e intensos de até 45 minutos por causa dos turnos de 12 horas.', status: 'consolidated', supportingEpisodeIds: [], contradictingEpisodeIds: [], validFrom: '2026-11-10', createdAt: '2026-11-10T10:00:00.000Z', updatedAt: '2026-11-10T10:00:00.000Z', revisionHistory: [] },
  { id: 'leg-cog-2', domain: 'nutrition', statement: 'Mantém a dieta com mais facilidade quando prepara as refeições da semana no domingo.', status: 'consolidated', supportingEpisodeIds: [], contradictingEpisodeIds: [], validFrom: '2026-11-15', createdAt: '2026-11-15T10:00:00.000Z', updatedAt: '2026-11-15T10:00:00.000Z', revisionHistory: [] },
  { id: 'leg-cog-3', domain: 'energy', statement: 'Talvez durma melhor sem café depois das 16h.', status: 'emerging_hypothesis', supportingEpisodeIds: [], contradictingEpisodeIds: [], validFrom: '2026-12-01', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', revisionHistory: [] },
];

const LIVING_PROFILE = 'Beatriz é enfermeira em Santos, treina de manhã antes dos turnos e está se adaptando a morar sozinha.';

async function main() {
  const base = createCleanOnboardingState({ partnerName: 'Beatriz', language: 'pt-BR', dateIso: '2026-12-11' });
  const state: GutoState = {
    ...base,
    revision: 1,
    duoName: `GUTO & ${base.settings.userName}`,
    access: { ...base.access, userId: UID },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-11-01', statement: 'Pacto oficial', active: true },
    memories: MEMORIES,
    cognitiveMap: {
      episodes: [],
      learnings: LEARNINGS,
      relations: [],
      livingProfileSummary: LIVING_PROFILE,
      pendingConsolidationCount: 0,
    },
  };
  await repo.save(UID, state);

  const expected = extractLegacyDuoMemories(state, UID, '', 200);
  const expectedTexts = expected.map((m) => m.text);
  check('P4 conjunto legado extraivel tem 8 itens (5 memorias ativas + 2 learnings consolidados + living profile)', expectedTexts.length === 8, `extraidos=${expectedTexts.length}`);

  const apiKey = process.env.GEMINI_API_KEY ?? '';
  const port = createMem0OssMemoryPort({ apiKey, env: process.env });
  check('P4 backend Mem0 real pgvector', port.backendKind === 'mem0_pgvector', port.backendKind);

  const { imported } = await migrateLegacyDuoMemoriesToMem0(port, {
    userId: UID,
    state,
    operationalDate: '2026-12-12',
  });
  check('P4 migracao importou exatamente o conjunto extraivel', imported === expectedTexts.length, `imported=${imported} expected=${expectedTexts.length}`);

  // PONTO DE CORTE para esta Dupla: verificacao com a bridge DESLIGADA.
  const portOff = createMem0OssMemoryPort({
    apiKey,
    env: { ...process.env, GUTO_MEM0_LEGACY_BRIDGE: '0' },
  });
  const all = await portOff.listAll({ userId: UID, state, topK: 50 });
  const mem0Texts = all.map((m) => m.text);
  const sources = [...new Set(all.map((m) => m.provenance.source))];
  check('P4 com bridge desligada, listAll vem SO do Mem0', all.length > 0 && sources.every((s) => !s.startsWith('legacy')), `fontes=${JSON.stringify(sources)} total=${all.length}`);

  let missing = 0;
  for (const text of expectedTexts) {
    const found = mem0Texts.some((t) => t.trim() === text.trim());
    if (!found) missing += 1;
    check(`P4 fato presente no Mem0: "${text.slice(0, 48)}..."`, found, found ? 'match exato' : 'AUSENTE');
  }
  check('P4 zero perda fato a fato', missing === 0, `ausentes=${missing}/${expectedTexts.length}`);

  const excluded = [
    'Mora em Campinas com a irmã.',
    'Queria voltar a correr 5 km sem dor no joelho.',
    'Talvez durma melhor sem café depois das 16h.',
  ];
  for (const text of excluded) {
    const leaked = mem0Texts.some((t) => t.includes(text.slice(0, 30)));
    check(`P4 item nao-migravel ausente: "${text.slice(0, 40)}..."`, !leaked, leaked ? 'VAZOU' : 'corretamente fora');
  }

  const recallCases: Array<{ query: string; needle: string }> = [
    { query: 'trabalho da Beatriz hospital turnos', needle: 'Hospital Santa Clara' },
    { query: 'alergia a camarão e frutos do mar', needle: 'camarão' },
    { query: 'onde a Beatriz mora atualmente', needle: 'Santos em novembro de 2026' },
    { query: 'preparo das refeições da semana e dieta', needle: 'domingo' },
  ];
  for (const rc of recallCases) {
    const recalled = await portOff.recall({ userId: UID, query: rc.query, state, topK: 6 });
    const hit = recalled.some((m) => m.text.includes(rc.needle));
    const legacyLeak = recalled.some((m) => m.provenance.source.startsWith('legacy'));
    check(`P4 recall bridge-off: "${rc.query}"`, hit && !legacyLeak, `hit=${hit} legacyLeak=${legacyLeak} resultados=${recalled.length}`);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`P4 SUMMARY: ${results.length - failed.length}/${results.length} checks PASS`);
  // O pool pg do Mem0 mantem o event loop vivo; encerra explicitamente.
  setTimeout(() => process.exit(failed.length > 0 ? 1 : 0), 300);
}

main().catch((err) => {
  console.error('P4 SCRIPT ERROR', err);
  process.exit(1);
});
