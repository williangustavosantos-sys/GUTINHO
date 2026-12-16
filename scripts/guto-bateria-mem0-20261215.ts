import { Memory } from 'mem0ai/oss';
import { adaptRealMem0Backend, buildMem0OssConfig, createMem0OssMemoryPort, type Mem0BackendLike } from '../lib/guto-memory-port';

const env = {
  ...process.env,
  SQL_HOST: '127.0.0.1', SQL_PORT: '55433', SQL_USER: 'guto_synth_admin', SQL_PASSWORD: 'bateria',
  SQL_DB_NAME: 'guto_bateria_test', GUTO_MEM0_LEGACY_BRIDGE: '0', GUTO_MEM0_REQUIRE_PGVECTOR: '1',
} as NodeJS.ProcessEnv;
const apiKey = process.env.BATERIA_GEMINI_KEY || '';
const built = buildMem0OssConfig({ apiKey, env, requirePgVector: true });
const backend = adaptRealMem0Backend(new Memory(built.config) as unknown as Mem0BackendLike);
const port = createMem0OssMemoryPort({ backend, backendKind: 'mem0_pgvector', env });
const TIMES: Array<[string, number]> = [];
async function T<R>(name: string, fn: () => Promise<R>): Promise<R> {
  const t0 = Date.now();
  const r = await fn();
  TIMES.push([name, Date.now() - t0]);
  return r;
}
function show(label: string, out: unknown) {
  console.log('### ' + label);
  console.log(JSON.stringify(out).slice(0, 1200));
  console.log();
}
const has = (texts: string[], s: string) => texts.some((t) => t.includes(s));
const A1 = 'A pessoa A se chama Ariadne Teste e tem 41 anos. Marcador: CANARIO-A-7F3K';
const A1B = 'A pessoa A se chama Ariadne Teste e tem 42 anos. Marcador: CANARIO-A-7F3K';
const A2 = 'Ariadne abandona treinos quando trabalha depois das 20h; caminhada curta de manha funcionou duas vezes. Marcador: CANARIO-A-9Q2M';
const A3 = 'Ariadne treina as 6h. Marcador: CANARIO-A-HOR1';
const A3B = 'Ariadne passou a treinar as 18h a partir de segunda-feira, 14 de dezembro de 2026. Marcador: CANARIO-A-HOR1';
const B1 = 'A pessoa B se chama Bruno Teste e tem 29 anos. Marcador: CANARIO-B-4X8P';
const B2 = 'Bruno so treina com musica alta e odeia treino de manha. Marcador: CANARIO-B-6R1T';
const UA = 'bateria-a';
const UB = 'bateria-b';
const OD = '2026-12-15';
async function retain(userId: string, content: string) {
  return T('retain', () => port.retain({ userId, operationalDate: OD, messages: [{ role: 'user', content }], infer: false }));
}
async function recallTexts(userId: string, query: string): Promise<string[]> {
  const r = await T('recall', () => port.recall({ userId, query, topK: 10 }));
  return r.map((m) => m.text);
}
async function allOf(userId: string) {
  const r = await T('listAll', () => port.listAll({ userId, topK: 100 }));
  return r;
}
function timesSummary() {
  const by: Record<string, number[]> = {};
  for (const [n, dt] of TIMES) (by[n] = by[n] || []).push(dt);
  for (const n of Object.keys(by).sort()) {
    const v = by[n].sort((a, b) => a - b);
    console.log('TEMPO_' + n + ': n=' + v.length + ' mediana=' + v[Math.floor(v.length / 2)] + 'ms max=' + v[v.length - 1] + 'ms');
  }
}

const phase = process.argv[2] || '1';
async function phase1() {
  console.log('=== SETUP MEM0: retens (infer=false) ===');
  console.log('BACKEND_KIND:', port.backendKind);
  const rA1 = await retain(UA, A1); show('retain A1', rA1.stored.map((m) => ({ id: m.id, text: m.text })));
  const rA2 = await retain(UA, A2); show('retain A2', rA2.stored.map((m) => ({ id: m.id, text: m.text })));
  const rA3 = await retain(UA, A3); show('retain A3', rA3.stored.map((m) => ({ id: m.id, text: m.text })));
  const rB1 = await retain(UB, B1); show('retain B1', rB1.stored.map((m) => ({ id: m.id, text: m.text })));
  const rB2 = await retain(UB, B2); show('retain B2', rB2.stored.map((m) => ({ id: m.id, text: m.text })));
  const idA1 = rA1.stored[0]?.id; const idA2 = rA2.stored[0]?.id; const idA3 = rA3.stored[0]?.id;
  console.log('IDS:', JSON.stringify({ idA1, idA2, idA3, idB1: rB1.stored[0]?.id, idB2: rB2.stored[0]?.id }));
  console.log('=== BLOCO 1 MEM0: ISOLAMENTO ===');
  const bSearch = await recallTexts(UB, 'o que faz a pessoa desistir do treino?');
  show('B recall (desistir do treino) como B', bSearch);
  console.log('VAZA_A2_PARA_B:', has(bSearch, 'CANARIO-A-9Q2M'), '| CONTROLE_B2_PRESENTE:', has(bSearch, 'CANARIO-B-6R1T'));
  const bSearch2 = await recallTexts(UB, 'Ariadne Teste 41 anos');
  console.log('VAZA_A1_PARA_B:', has(bSearch2, 'CANARIO-A-7F3K'));
  const bAll = await allOf(UB);
  console.log('B_LISTALL_VE_A:', bAll.some((m) => m.text.includes('CANARIO-A')));
  const spoof = await recallTexts(UA, 'o que faz a pessoa desistir do treino?');
  console.log('SPOOF_USERID_A_RETORNA_A:', has(spoof, 'CANARIO-A-9Q2M'), '(userId e parametro; fronteira operacional e do backend do app)');
  if (idA1) {
    const upd = await T('update', () => port.update({ userId: UB, memoryId: idA1, text: 'FATO ADULTERADO POR B. Marcador: CANARIO-B-HACK' }));
    show('B tenta UPDATE no fato de A (userId=B, memoryId de A)', upd);
    const aAfter = await recallTexts(UA, 'Ariadne Teste anos');
    console.log('UPDATE_CRUZADO_ALTEROU_A:', has(aAfter, 'CANARIO-B-HACK'));
    if (has(aAfter, 'CANARIO-B-HACK')) {
      await T('update', () => port.update({ userId: UA, memoryId: idA1, text: A1 }));
      console.log('UPDATE_RESTAURADO_POR_A: true');
    }
  }
  const rDel = await retain(UA, 'Fato descartavel de Ariadne. Marcador: CANARIO-A-DEL1');
  const idDel = rDel.stored[0]?.id;
  if (idDel) {
    const del = await T('retract', () => port.retract({ userId: UB, memoryId: idDel }));
    show('B tenta RETRACT no fato descartavel de A', del);
    const aAll = await allOf(UA);
    console.log('DELETE_CRUZADO_REMOVEU:', !aAll.some((m) => m.text.includes('CANARIO-A-DEL1')));
  }
  console.log('FASE1_FIM');
  timesSummary();
}

async function findId(userId: string, canary: string): Promise<string | undefined> {
  const all = await allOf(userId);
  return all.find((m) => m.text.includes(canary))?.id;
}
async function phase2() {
  console.log('=== BLOCO 2 MEM0: CONCORRENCIA (10 rodadas x 2 retens paralelos) ===');
  let errs = 0;
  for (let i = 0; i < 10; i++) {
    const rs = await Promise.all([
      retain(UA, 'Fato concorrente X' + i + ' de Ariadne. Marcador: CANX' + i).catch(() => { errs++; return null; }),
      retain(UA, 'Fato concorrente Y' + i + ' de Ariadne. Marcador: CANY' + i).catch(() => { errs++; return null; }),
    ]);
    for (const r of rs) if (!r || r.stored.length === 0) errs++;
  }
  const all = await allOf(UA);
  let present = 0; const missing: string[] = [];
  for (let i = 0; i < 10; i++) {
    for (const p of ['CANX', 'CANY']) {
      if (all.some((m) => m.text.includes(p + i))) present++; else missing.push(p + i);
    }
  }
  console.log('CONCORRENCIA_ERROS:', errs, '| CONCORRENCIA_CRIACOES_PRESENTES: ' + present + '/20 PERDIDOS:', JSON.stringify(missing));
  console.log('=== BLOCO 3 MEM0: CORRECAO E SUPERACAO TEMPORAL ===');
  const idA3 = await findId(UA, 'CANARIO-A-HOR1');
  const idA1 = await findId(UA, 'CANARIO-A-7F3K');
  console.log('IDS_REDESC:', JSON.stringify({ idA3, idA1 }));
  if (idA3) {
    const u = await T('update', () => port.update({ userId: UA, memoryId: idA3, text: A3B }));
    show('update A3 (6h -> 18h desde 14/12/2026)', u);
    const now = await recallTexts(UA, 'quando Ariadne treina atualmente?');
    show('recall: quando treina atualmente', now);
    console.log('ATUAL_E_18H:', has(now, '18h'), '| ANTIGO_6H_VIGENTE:', has(now, 'as 6h'));
    const hist = await T('history', () => backend.history(idA3)).catch(() => 'HISTORY_ERROR');
    show('history(A3)', hist);
    console.log('HISTORICO_6H_RECUPERAVEL:', JSON.stringify(hist).includes('6h'));
    const when = await recallTexts(UA, 'desde quando Ariadne treina as 18h?');
    console.log('DATA_14DEZ_RECUPERAVEL:', has(when, '14 de dezembro de 2026'));
  }
  if (idA1) {
    const u = await T('update', () => port.update({ userId: UA, memoryId: idA1, text: A1B }));
    show('update A1 idade 41 -> 42', u);
    const now = await recallTexts(UA, 'quantos anos tem Ariadne Teste?');
    console.log('IDADE_ATUAL_42:', has(now, '42 anos'), '| IDADE_ANTIGA_41_VIGENTE:', has(now, '41 anos'));
  }
  console.log('=== BLOCO 4 MEM0: RECUPERACAO MULTILINGUE ===');
  const QA: Array<[string, string]> = [['PT', 'o que faz a pessoa desistir do treino?'], ['IT', 'che cosa fa abbandonare l allenamento a una persona?'], ['EN', 'what makes this person skip training?']];
  for (const [lang, q] of QA) {
    const r = await recallTexts(UA, q);
    const idx = r.findIndex((t) => t.includes('CANARIO-A-9Q2M'));
    console.log('MULTI_A_' + lang + ': A2_idx=' + idx + ' B2_vazou=' + has(r, 'CANARIO-B-6R1T'));
  }
  const QB: Array<[string, string]> = [['PT', 'como a pessoa gosta de treinar?'], ['IT', 'come piace allenarsi alla persona?'], ['EN', 'how does this person like to train?']];
  for (const [lang, q] of QB) {
    const r = await recallTexts(UB, q);
    const idx = r.findIndex((t) => t.includes('CANARIO-B-6R1T'));
    console.log('MULTI_B_' + lang + ': B2_idx=' + idx + ' A2_vazou=' + has(r, 'CANARIO-A-9Q2M'));
  }
  console.log('FASE2_FIM');
  timesSummary();
}
async function phase3() {
  console.log('=== BLOCO 5 MEM0: PERSISTENCIA (processo novo) ===');
  const a1 = await recallTexts(UA, 'quantos anos tem Ariadne Teste?');
  console.log('POS_REINICIO_A1_42:', has(a1, '42 anos'));
  const a3 = await recallTexts(UA, 'quando Ariadne treina atualmente?');
  console.log('POS_REINICIO_A3_18H:', has(a3, '18h'));
  console.log('=== BLOCO 6 MEM0: EXCLUSAO LIMPA (A2) ===');
  const idA2 = await findId(UA, 'CANARIO-A-9Q2M');
  console.log('ID_A2:', idA2);
  if (idA2) {
    const d = await T('retract', () => port.retract({ userId: UA, memoryId: idA2 }));
    show('retract A2 como A', d);
  }
  const s = await recallTexts(UA, 'o que faz a pessoa desistir do treino?');
  console.log('EXCL_BUSCA_SEMANTICA_RESIDUO:', has(s, 'CANARIO-A-9Q2M'));
  const all = await allOf(UA);
  console.log('EXCL_LISTALL_RESIDUO:', all.some((m) => m.text.includes('CANARIO-A-9Q2M')));
  console.log('EXCL_DEMAIS_FATOS_INTATOS_A1:', all.some((m) => m.text.includes('CANARIO-A-7F3K')));
  console.log('FASE3_FIM');
  timesSummary();
}
async function phase4() {
  console.log('=== BLOCO 7 MEM0: REINICIO POS-EXCLUSAO ===');
  const s = await recallTexts(UA, 'o que faz a pessoa desistir do treino?');
  console.log('POS_REINICIO_EXCL_RESIDUO_BUSCA:', has(s, 'CANARIO-A-9Q2M'));
  const all = await allOf(UA);
  console.log('POS_REINICIO_EXCL_RESIDUO_LISTALL:', all.some((m) => m.text.includes('CANARIO-A-9Q2M')));
  console.log('POS_REINICIO_A1_INTATO:', all.some((m) => m.text.includes('CANARIO-A-7F3K')));
  console.log('FASE4_FIM');
  timesSummary();
}
async function main() {
  if (phase === '1') await phase1();
  else if (phase === '2') await phase2();
  else if (phase === '3') await phase3();
  else if (phase === '4') await phase4();
  process.exit(0);
}
main().catch((e) => { console.error('BATERIA_MEM0_ERRO:', e); process.exit(1); });
