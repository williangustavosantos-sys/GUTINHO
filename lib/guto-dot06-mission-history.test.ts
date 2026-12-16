import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanOnboardingState } from './guto-seed';
import {
  applyInitialCalibration,
  completeActivationPacto,
  updateCalibrationProfileAndReevaluate,
  advanceStateToDate,
  completeOfficialDailyMission,
} from './guto-engine';
import { executeGutoCapabilityAsync } from './guto-capabilities';
import { buildPromptLayers } from './guto-agent';
import type { GutoState } from './guto-types';

// DOT-06 (validação independente do Dot, 2026-12-16): na semana seguinte,
// Nora perguntou o que realmente tinha registrado; o GUTO acertou a ausência
// de treinos, mas citou só o descanso/água de HOJE e omitiu a missão de
// hidratação concluída em 16/12 (+30 XP), preservada no estado. Causa geral:
// o desfecho das missões diárias (state.dailyMissions) não chegava a
// nenhuma superfície de leitura — nem ao dossiê (compactPulse), nem à
// ferramenta de trajetória. Correção: recentDailyMissions no dossiê e em
// get_dupla_trajectory. Conclusão de missão é fato próprio, distinto do
// volume de água do dia (0 ml hoje não apaga a missão concluída de ontem).

function makeState(dateIso: string): GutoState {
  let state = createCleanOnboardingState({ dateIso, partnerName: 'Nora', language: 'en-US' });
  state = applyInitialCalibration(
    state,
    { ...state.activation.calibration, country: 'Italy', city: 'Milan', weightKg: 64 },
    'recomposicao',
  );
  state = completeActivationPacto(state);
  return updateCalibrationProfileAndReevaluate(state, {
    confirmPhysicalReadiness: true,
    confirmFoodReadiness: true,
  });
}

async function completeHydrationMission(state: GutoState): Promise<GutoState> {
  const done = completeOfficialDailyMission(state, { type: 'HYDRATION', outcome: 'completed' });
  return done.nextState;
}

test('DOT-06: missão concluída aparece no dossiê dias depois, mesmo com 0 ml hoje', async () => {
  const dayOne = await completeHydrationMission(makeState('2026-12-16'));
  const entry = (dayOne.dailyMissions ?? []).find((m) => m.operationalDay === '2026-12-16');
  assert.equal(entry?.status, 'COMPLETED');
  assert.equal(entry?.xpDelta, 30);

  const nextWeek = advanceStateToDate(dayOne, '2026-12-21');
  const layers = buildPromptLayers(nextWeek, { mode: 'chat' });
  const dossier = layers.contextDossierJson as Record<string, unknown>;
  const recent = dossier.recentDailyMissions as string[] | undefined;
  assert.ok(Array.isArray(recent), 'o dossiê precisa carregar o histórico recente de missões');
  assert.ok(
    recent.some((line) => line.startsWith('2026-12-16') && line.includes('HYDRATION') && line.includes('COMPLETED') && line.includes('+30XP')),
    `a missão de hidratação concluída em 16/12 (+30 XP) precisa constar: ${JSON.stringify(recent)}`,
  );
  const nutrition = dossier.nutritionToday as { waterMl: string };
  assert.ok(nutrition.waterMl.startsWith('0/'), 'hoje tem 0 ml — e mesmo assim o histórico permanece');
});

test('DOT-06: get_dupla_trajectory devolve o histórico oficial de missões', async () => {
  const dayOne = await completeHydrationMission(makeState('2026-12-16'));
  const nextWeek = advanceStateToDate(dayOne, '2026-12-21');
  const out = await executeGutoCapabilityAsync(nextWeek, 'get_dupla_trajectory', {}, { userMessage: '' });
  assert.equal(out.result.ok, true);
  const missions = (out.result.data?.recentDailyMissions ?? []) as Array<{
    date: string; type: string; status: string; xpDelta: number;
  }>;
  const found = missions.find((m) => m.date === '2026-12-16');
  assert.ok(found, 'a leitura oficial precisa incluir a missão de 16/12');
  assert.equal(found.type, 'HYDRATION');
  assert.equal(found.status, 'COMPLETED');
  assert.equal(found.xpDelta, 30);
  assert.ok(Number(out.result.data?.completedMissionsCount ?? 0) >= 1);
});
