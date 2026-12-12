/**
 * Ruptura cont. P3 (2026-12-12): continuidade operacional no ambiente isolado.
 * Prova a virada das 04h via advanceStateToDate (a mesma funcao que o scheduler
 * executa com saveWithRevisionCheck) + persistencia no repositorio oficial,
 * SEM tocar no relogio do Mac: as datas sao semeadas no estado sintetico.
 * Cenarios: (1) dia com missao elegivel nao cumprida -> FAILED -20 XP
 * idempotente; (2) dia bloqueado por prontidao fisica pendente -> PROTECTED,
 * 0 XP, treino do dia seguinte pendente/vazio; (3) virada de semana
 * (domingo -> segunda) com plano semanal e merito periodico por data.
 */
import { serverFileGutoRepository as repo } from '../lib/guto-storage';
import { createCleanOnboardingState } from '../lib/guto-seed';
import {
  advanceStateToDate,
  resolveOfficialDailyMission,
} from '../lib/guto-engine';
import type { GutoState } from '../lib/guto-types';

const results: Array<{ check: string; ok: boolean; detail: string }> = [];
function check(name: string, ok: boolean, detail: string) {
  results.push({ check: name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
}

function makeDuo(userId: string, dateIso: string, physical: 'confirmed' | 'pending_confirmation'): GutoState {
  const base = createCleanOnboardingState({ partnerName: 'Teste', language: 'pt-BR', dateIso });
  return {
    ...base,
    revision: 1,
    duoName: `GUTO & ${base.settings.userName}`,
    access: { ...base.access, userId },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: '2026-12-01', statement: 'Pacto oficial', active: true },
    safetyReadiness: { physical, food: 'confirmed' },
  };
}

async function main() {
  const mode = process.argv[2] ?? 'run';

  if (mode === 'verify') {
    const s = await repo.load('ruptura-p3-dia');
    if (!s) throw new Error('dupla ruptura-p3-dia nao encontrada no reload');
    console.log(JSON.stringify({
      activeDate: s.activeDate,
      xpTotal: s.xpTotal,
      missions: (s.dailyMissions ?? []).map((m) => ({ day: m.operationalDay, status: m.status, xpDelta: m.xpDelta })),
      workoutDate: s.workout.date,
      workoutExercises: s.workout.exercises.length,
      historyDays: (s.workoutHistory ?? []).map((h) => h.date),
    }, null, 1));
    return;
  }

  // ---- Cenario 1: missao elegivel nao cumprida -> FAILED + -20 XP ----
  const uid1 = 'ruptura-p3-dia';
  let s1 = makeDuo(uid1, '2026-12-11', 'confirmed');
  const mission11 = resolveOfficialDailyMission(s1, '2026-12-11');
  s1 = {
    ...s1,
    dailyMissions: [mission11],
    xpTotal: 160,
    xpByDate: { '2026-12-10': 100, '2026-12-11': 60 },
    xpEventKeys: ['pacto:initial_reserve', 'log:2026-12-11:water', 'log:2026-12-11:meal'],
  };
  const xpBefore = s1.xpTotal;
  const xpDayBefore = s1.xpByDate['2026-12-11'] ?? 0;
  const savedS1 = await repo.save(uid1, s1);
  s1 = savedS1;

  const adv1 = advanceStateToDate(s1, '2026-12-12');
  const m11 = (adv1.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-11');
  check('P3.1 missao do dia anterior fecha FAILED', m11?.status === 'FAILED', `status=${m11?.status} xpDelta=${m11?.xpDelta}`);
  check('P3.1 penalidade de -20 XP aplicada uma vez', adv1.xpTotal === xpBefore - 20, `xpTotal ${xpBefore} -> ${adv1.xpTotal}`);
  check('P3.1 merito do dia anterior reduzido pelo mesmo delta', (adv1.xpByDate['2026-12-11'] ?? 0) === xpDayBefore - 20, `xpByDate[2026-12-11] ${xpDayBefore} -> ${adv1.xpByDate['2026-12-11']}`);
  check('P3.1 activeDate avancou', adv1.activeDate === '2026-12-12', adv1.activeDate);
  check('P3.1 treino do novo dia construido na data certa', adv1.workout.date === '2026-12-12', `workout.date=${adv1.workout.date} exercises=${adv1.workout.exercises.length}`);
  const mission12 = resolveOfficialDailyMission(adv1, '2026-12-12');
  check('P3.1 nova missao do dia existe', Boolean(mission12 && mission12.operationalDay === '2026-12-12'), `type=${mission12?.type} status=${mission12?.status}`);

  const advSameDay = advanceStateToDate(adv1, '2026-12-12');
  check('P3.1 idempotencia: avancar para o mesmo dia nao reaplica penalidade', advSameDay.xpTotal === adv1.xpTotal, `xpTotal=${advSameDay.xpTotal}`);

  const saved = await repo.saveWithRevisionCheck(uid1, adv1, s1.revision);
  check('P3.1 virada persistida no repositorio oficial', saved.activeDate === '2026-12-12', `revision ${s1.revision} -> ${saved.revision}`);

  // ---- Cenario 2: prontidao fisica pendente -> missao PROTECTED, sem -20 ----
  const uid2 = 'ruptura-p3-safety';
  let s2 = makeDuo(uid2, '2026-12-11', 'pending_confirmation');
  const missionP = resolveOfficialDailyMission(s2, '2026-12-11');
  s2 = { ...s2, dailyMissions: [missionP] };
  await repo.save(uid2, s2);
  const adv2 = advanceStateToDate(s2, '2026-12-12');
  const mP = (adv2.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-11');
  check('P3.2 missao bloqueada por seguranca vira PROTECTED', mP?.status === 'PROTECTED', `status=${mP?.status} xpDelta=${mP?.xpDelta} reason=${mP?.protectedReason ?? ''}`);
  check('P3.2 nenhum XP removido', adv2.xpTotal === s2.xpTotal, `xpTotal ${s2.xpTotal} -> ${adv2.xpTotal}`);
  check('P3.2 treino do novo dia fica pendente e vazio ate confirmacao', adv2.workout.status === 'pendente' && adv2.workout.exercises.length === 0, `status=${adv2.workout.status} exercises=${adv2.workout.exercises.length}`);

  // ---- Cenario 3: virada de semana domingo -> segunda ----
  const uid3 = 'ruptura-p3-semana';
  let s3 = makeDuo(uid3, '2026-12-13', 'confirmed'); // 2026-12-13 = domingo
  const missionSun = resolveOfficialDailyMission(s3, '2026-12-13');
  s3 = { ...s3, dailyMissions: [missionSun] };
  await repo.save(uid3, s3);
  const adv3 = advanceStateToDate(s3, '2026-12-14'); // segunda-feira
  check('P3.3 activeDate na segunda-feira', adv3.activeDate === '2026-12-14', adv3.activeDate);
  check('P3.3 treino de segunda nasce do plano semanal', adv3.workout.date === '2026-12-14' && adv3.workout.exercises.length > 0, `status=${adv3.workout.status} exercises=${adv3.workout.exercises.length} title=${adv3.workout.title}`);
  const missionMon = resolveOfficialDailyMission(adv3, '2026-12-14');
  check('P3.3 missao de segunda existe', missionMon.operationalDay === '2026-12-14', `type=${missionMon.type}`);
  check('P3.3 merito periodico separado por data (semana nova comeca limpa)', (adv3.xpByDate['2026-12-14'] ?? 0) === 0 && typeof adv3.xpByDate['2026-12-13'] === 'number', `xpByDate=${JSON.stringify(adv3.xpByDate)}`);
  const planBefore = JSON.stringify(s3.weeklyPlan.days.map((d) => ({ dow: d.dayOfWeek, rest: d.isRestDay, n: d.exercises?.length ?? 0 })));
  const planAfter = JSON.stringify(adv3.weeklyPlan.days.map((d) => ({ dow: d.dayOfWeek, rest: d.isRestDay, n: d.exercises?.length ?? 0 })));
  check('P3.3 plano semanal atravessa a virada de semana intacto', planBefore === planAfter, 'estrutura de dias identica');

  const failed = results.filter((r) => !r.ok);
  console.log(`P3 SUMMARY: ${results.length - failed.length}/${results.length} checks PASS`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('P3 SCRIPT ERROR', err);
  process.exit(1);
});
