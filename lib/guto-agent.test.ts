import test from 'node:test';
import { isolateTestDataDir } from './guto-test-data-dir';
const TEST_DATA_DIR = isolateTestDataDir('guto-agent-');
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Content, FunctionDeclaration } from '@google/genai';
import { createInitialGutoState, shiftIsoDate } from './guto-seed';
import {
  buildCompactOrientationPrompt,
  runGutoTurn,
  runProactiveCheck,
  type AgentModelRunner,
  type AgentTurnModelResponse,
} from './guto-agent';
import { commitProposal, rejectProposal } from './guto-engine';
import { RevisionConflictError, serverFileGutoRepository } from './guto-storage';

/**
 * Harness determinístico para testar o loop unificado multi-round (chat + proatividade),
 * carregamento progressivo de domínios, enforcement de permissões e persistência
 * sem exigir GEMINI_API_KEY nem gerar chamadas pagas nos testes unitários.
 */
function createScriptedRunner(
  script: Array<
    (params: { contents: Content[]; declarations: FunctionDeclaration[] }) => AgentTurnModelResponse
  >,
): AgentModelRunner {
  let step = 0;
  return {
    async generateTurn({ contents, declarations }) {
      const fn = script[step];
      step += 1;
      if (!fn) {
        return { text: 'Encerrado.' };
      }
      return fn({ contents, declarations });
    },
  };
}

test('Scenario 1: Multi-intent turn (Thursday travel + no rice + 20min workout) + progressive domain loading', async () => {
  const base = createInitialGutoState('2026-05-12');
  const thursday = shiftIsoDate('2026-05-12', 2);

  const compactPrompt = buildCompactOrientationPrompt(base);
  assert.ok(compactPrompt.length < 4500, `Compact orientation prompt too large: ${compactPrompt.length}`);
  assert.equal(compactPrompt.includes('Arroz branco cozido'), false);

  const runner = createScriptedRunner([
    ({ declarations }) => {
      // Multi-intent auto-mounts core + training + nutrition, WITHOUT unnecessary meta/proactive schemas
      const names = declarations.map((d) => d.name);
      assert.ok(names.includes('get_nutrition_plan'));
      assert.ok(names.includes('adapt_today_workout'));
      assert.ok(names.includes('propose_commitment_change'));
      assert.equal(names.includes('stay_silent'), false);
      return {
        functionCalls: [
          { id: 'c1', name: 'get_nutrition_plan', args: { mealCategory: 'almoco' } },
          { id: 'c2', name: 'adapt_today_workout', args: { availableMinutes: 20 } },
          {
            id: 'c3',
            name: 'propose_commitment_change',
            args: {
              mode: 'schedule',
              title: 'Viagem',
              date: thursday,
              startTime: '08:00',
              endTime: '18:00',
              category: 'viagem',
            },
          },
        ],
        modelContent: {
          role: 'model',
          parts: [
            { functionCall: { id: 'c1', name: 'get_nutrition_plan', args: { mealCategory: 'almoco' } } },
            { functionCall: { id: 'c2', name: 'adapt_today_workout', args: { availableMinutes: 20 } } },
            {
              functionCall: {
                id: 'c3',
                name: 'propose_commitment_change',
                args: {
                  mode: 'schedule',
                  title: 'Viagem',
                  date: thursday,
                  startTime: '08:00',
                  endTime: '18:00',
                  category: 'viagem',
                },
              },
            },
          ],
        },
      };
    },
    ({ contents }) => {
      const last = contents[contents.length - 1];
      const respJson = JSON.stringify(last.parts);
      assert.ok(respJson.includes('Arroz branco cozido'));
      assert.ok(respJson.includes('150'));
      return {
        text: 'Já adaptei seu treino de hoje para 20 minutos e deixei o card da viagem de quinta pronto para você confirmar. No almoço oficial são 150g de arroz — qual carbo você tem aí hoje?',
      };
    },
  ]);

  const turn1 = await runGutoTurn({
    state: base,
    userMessage: 'Tenho viagem quinta-feira, acabou meu arroz e hoje só tenho 20 minutos para treinar',
    modelRunner: runner,
  });

  assert.equal(turn1.aiCallsCount, 2);
  assert.equal(turn1.providerAttempts, 2);
  assert.equal(turn1.failedAttempts, 0);
  // FLOORPLAN-CARDS: a adaptação do treino agora nasce como card — no turno
  // a sessão oficial NÃO muda; há DOIS cards pendentes (viagem + adaptação).
  assert.equal(turn1.nextState.workout.durationMin, 55);
  assert.equal(turn1.nextState.workout.baseDurationMin, 55);
  assert.equal(turn1.nextState.xpTotal, base.xpTotal, 'Workout adaptation must NOT award duplicate XP');
  assert.equal(turn1.createdProposals.length, 2);
  assert.deepEqual(
    turn1.createdProposals.map((p) => p.type).sort(),
    ['adapt_today_workout', 'schedule_commitment'],
  );
  const adaptCard = turn1.createdProposals.find((p) => p.type === 'adapt_today_workout');
  const afterCard = commitProposal(turn1.nextState, adaptCard!.id);
  assert.equal(afterCard.ok, true, afterCard.message);
  assert.equal(afterCard.nextState.workout.durationMin, 20);
  assert.equal(afterCard.nextState.workout.baseDurationMin, 55);
  assert.equal(
    turn1.nextState.commitments.some((c) => c.title === 'Viagem'),
    false,
  );

  // Follow-up: full native toolset available without keyword gating, model respects user intent
  const runner2 = createScriptedRunner([
    ({ declarations }) => {
      const names = declarations.map((d) => d.name);
      assert.ok(names.includes('calculate_food_substitution'));
      assert.ok(names.includes('adapt_today_workout'), 'Full native toolset is available without keyword gating');
      assert.equal(names.includes('stay_silent'), false);
      return {
        functionCalls: [
          {
            id: 'c4',
            name: 'calculate_food_substitution',
            args: {
              originalFood: 'Arroz branco cozido',
              substituteFood: 'polenta',
              mealCategory: 'almoco',
            },
          },
        ],
        modelContent: {
          role: 'model',
          parts: [
            {
              functionCall: {
                id: 'c4',
                name: 'calculate_food_substitution',
                args: {
                  originalFood: 'Arroz branco cozido',
                  substituteFood: 'polenta',
                  mealCategory: 'almoco',
                },
              },
            },
          ],
        },
      };
    },
    ({ contents }) => {
      const respText = JSON.stringify(contents[contents.length - 1].parts);
      assert.ok(respText.includes('Polenta cozida'));
      assert.ok(respText.includes('honestEquivalenceNote'));
      return {
        text: 'Para manter o carboidrato dos 150g de arroz, use cerca de 275g de polenta cozida hoje (+1 kcal de diferença). Não mexi na sua dieta oficial.',
      };
    },
  ]);

  const turn2 = await runGutoTurn({
    state: turn1.nextState,
    userMessage: 'Tenho polenta. Só me dá a sugestão, não salva na dieta',
    modelRunner: runner2,
  });

  assert.equal(turn2.stateChanged, false);
  assert.equal(turn2.createdProposals.length, 0);
  const lunchSlot = turn2.nextState.dietPlan.slots.find((s) => s.category === 'almoco');
  assert.equal(lunchSlot?.items[0].name, 'Arroz branco cozido');
});

test('Scenario 2: Explicit revise_proposal(targetProposalId) updates targeted trip while unlock_capabilities expands domains on demand', async () => {
  const base = createInitialGutoState('2026-05-12');
  const thursday = shiftIsoDate('2026-05-12', 2);
  const friday = shiftIsoDate('2026-05-12', 3);

  const t1 = await runGutoTurn({
    state: base,
    userMessage: 'Viajo para Belo Horizonte quinta',
    modelRunner: createScriptedRunner([
      () => ({
        functionCalls: [
          {
            id: 'p1',
            name: 'propose_commitment_change',
            args: { mode: 'schedule', title: 'Viagem para Belo Horizonte', date: thursday, category: 'viagem' },
          },
        ],
        modelContent: {
          role: 'model',
          parts: [
            {
              functionCall: {
                id: 'p1',
                name: 'propose_commitment_change',
                args: { mode: 'schedule', title: 'Viagem para Belo Horizonte', date: thursday, category: 'viagem' },
              },
            },
          ],
        },
      }),
      () => ({ text: 'Card da viagem pronto.' }),
    ]),
  });

  const propId = t1.createdProposals[0].id;
  // Verify compact pulse exposes exact pending proposal ID!
  const pulsePrompt = buildCompactOrientationPrompt(t1.nextState);
  assert.ok(pulsePrompt.includes(propId), 'Compact pulse must expose exact pending proposalId for revision');

  // Indirect message without training keywords -> training tools are ALREADY available natively on Round 1!
  const t2 = await runGutoTurn({
    state: t1.nextState,
    userMessage: 'Na verdade mudei para sexta e hoje estou apertado demais',
    modelRunner: createScriptedRunner([
      ({ declarations }) => {
        assert.ok(declarations.some((d) => d.name === 'adapt_today_workout'));
        assert.ok(declarations.some((d) => d.name === 'propose_commitment_change'));
        return {
          functionCalls: [
            {
              id: 'p2',
              name: 'propose_commitment_change',
              args: {
                mode: 'revise_proposal',
                targetProposalId: propId,
                title: 'Viagem para Belo Horizonte',
                date: friday,
                category: 'viagem',
              },
            },
            { id: 'a1', name: 'adapt_today_workout', args: { availableMinutes: 25 } },
          ],
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'p2',
                  name: 'propose_commitment_change',
                  args: {
                    mode: 'revise_proposal',
                    targetProposalId: propId,
                    title: 'Viagem para Belo Horizonte',
                    date: friday,
                    category: 'viagem',
                  },
                },
              },
              {
                functionCall: {
                  id: 'a1',
                  name: 'adapt_today_workout',
                  args: { availableMinutes: 25 },
                },
              },
            ],
          },
        };
      },
      () => ({
        text: 'Atualizei o card da viagem para sexta e enxuguei seu treino de hoje para 25 minutos.',
      }),
    ]),
  });

  const pendingProps = t2.nextState.proposals.filter((p) => p.status === 'pending');
  // FLOORPLAN-CARDS: além do card revisado da viagem, a adaptação do treino
  // de hoje também é um card pendente — a sessão oficial não muda no turno.
  const tripCards = pendingProps.filter((p) => p.type === 'schedule_commitment' || p.type === 'reschedule_commitment');
  assert.equal(tripCards.length, 1);
  assert.equal(tripCards[0].payload.date, friday);
  const adaptCard2 = pendingProps.find((p) => p.type === 'adapt_today_workout');
  assert.ok(adaptCard2, 'a adaptação de hoje virou card pendente');
  assert.notEqual(t2.nextState.workout.durationMin, 25);
  const afterAdapt2 = commitProposal(t2.nextState, adaptCard2!.id);
  assert.equal(afterAdapt2.ok, true, afterAdapt2.message);
  assert.equal(afterAdapt2.nextState.workout.durationMin, 25);
});

test('Scenario 3: Failed tool execution & honest provider attempt telemetry never hide failures', async () => {
  const base = createInitialGutoState('2026-05-12');
  const runner = createScriptedRunner([
    () => ({
      functionCalls: [{ id: 'bad1', name: 'adapt_today_workout', args: { availableMinutes: 5 } }],
      modelContent: {
        role: 'model',
        parts: [{ functionCall: { id: 'bad1', name: 'adapt_today_workout', args: { availableMinutes: 5 } } }],
      },
      modelUsed: 'gemini-4-hydrogen',
      providerAttempts: [
        { model: 'gemini-3.1-flash-lite', ok: false, error: '503 UNAVAILABLE', latencyMs: 420 },
        { model: 'gemini-4-hydrogen', ok: true, latencyMs: 1100 },
      ],
    }),
    ({ contents }) => {
      const toolReply = JSON.stringify(contents[contents.length - 1].parts);
      assert.ok(toolReply.includes('"ok":false'));
      return {
        text: 'Não consegui adaptar para 5 minutos porque o mínimo operacional é 15 minutos.',
        modelUsed: 'gemini-3.1-flash-lite',
        providerAttempts: [{ model: 'gemini-3.1-flash-lite', ok: true, latencyMs: 600 }],
      };
    },
  ]);

  const res = await runGutoTurn({
    state: base,
    userMessage: 'Adapta meu treino para 5 minutos',
    modelRunner: runner,
  });

  assert.equal(res.stateChanged, false);
  assert.equal(res.actions[0].ok, false);
  assert.equal(res.aiCallsCount, 2);
  assert.equal(res.providerAttempts, 3, 'Must honestly count failed primary attempt + fallback + round 2!');
  assert.equal(res.failedAttempts, 1);
});

test('Scenario 4: Unified CEREBROGUTO proactivity uses real capabilities, supports stay_silent, and deduplicates across triggers', async () => {
  const calmState = createInitialGutoState('2026-05-12');
  const calmRes = await runProactiveCheck({
    state: calmState,
    modelRunner: createScriptedRunner([
      () => {
        throw new Error('AI should NEVER be invoked when deterministic scanner finds no trigger!');
      },
    ]),
  });
  assert.equal(calmRes.contacted, false);
  assert.equal(calmRes.aiCallsCount, 0);

  // Confirmed travel tomorrow -> unified runtime CAN inspect workout before talking!
  const tomorrow = shiftIsoDate('2026-05-12', 1);
  const withTravel = {
    ...calmState,
    commitments: [
      ...calmState.commitments,
      {
        id: 'cmt-trip-pro',
        date: tomorrow,
        startTime: '08:00',
        endTime: '18:00',
        title: 'Viagem para Florianópolis',
        category: 'viagem' as const,
        priority: 'alta' as const,
        status: 'pendente' as const,
        source: 'guto' as const,
      },
    ],
  };

  const contactRes = await runProactiveCheck({
    state: withTravel,
    modelRunner: createScriptedRunner([
      ({ declarations }) => {
        // Unified runtime exposes BOTH real capabilities AND stay_silent!
        assert.ok(declarations.some((d) => d.name === 'get_workout_context'));
        assert.ok(declarations.some((d) => d.name === 'stay_silent'));
        return {
          functionCalls: [{ id: 'pw1', name: 'get_workout_context', args: {} }],
          modelContent: {
            role: 'model',
            parts: [{ functionCall: { id: 'pw1', name: 'get_workout_context', args: {} } }],
          },
        };
      },
      () => ({
        text: 'Amanhã tem sua viagem para Florianópolis. Quer enxugar o treino de hoje ou já deixar proteção de XP engatilhada?',
      }),
    ]),
  });
  assert.equal(contactRes.contacted, true);
  assert.equal(contactRes.aiCallsCount, 2);
  assert.equal(contactRes.actions[0].toolName, 'get_workout_context');
  assert.equal(contactRes.proactiveMessage?.isProactive, true);

  // Immediate re-run is deduplicated -> 0 AI calls!
  const secondRun = await runProactiveCheck({
    state: contactRes.nextState,
    modelRunner: createScriptedRunner([
      () => {
        throw new Error('Already-handled trigger must NOT trigger AI again!');
      },
    ]),
  });
  assert.equal(secondRun.contacted, false);
  assert.equal(secondRun.aiCallsCount, 0);

  // If the user reschedules the trip to another day (within 48h), event hash changes -> re-evaluates!
  const todayTrip = {
    ...contactRes.nextState,
    commitments: contactRes.nextState.commitments.map((c) =>
      c.id === 'cmt-trip-pro' ? { ...c, date: '2026-05-12', startTime: '10:00' } : c,
    ),
  };
  const silentRes = await runProactiveCheck({
    state: todayTrip,
    modelRunner: createScriptedRunner([
      () => ({
        functionCalls: [
          {
            id: 'ss1',
            name: 'stay_silent',
            args: { reason: 'Lucas acabou de ajustar a viagem agora mesmo.' },
          },
        ],
        modelContent: {
          role: 'model',
          parts: [
            {
              functionCall: {
                id: 'ss1',
                name: 'stay_silent',
                args: { reason: 'Lucas acabou de ajustar a viagem agora mesmo.' },
              },
            },
          ],
        },
      }),
    ]),
  });
  assert.equal(silentRes.contacted, false);
  assert.equal(silentRes.aiCallsCount, 1);
  assert.equal(silentRes.nextState.proactive.lastDecision, 'silent');
});

test('Scenario 5: Server persistence enforces optimistic concurrency (RevisionConflictError) and survives reload', async () => {
  const testUserId = `test-user-${Date.now()}`;
  const base = createInitialGutoState('2026-05-12');
  base.access.userId = testUserId;

  const thursday = shiftIsoDate('2026-05-12', 2);
  const proposed = await runGutoTurn({
    state: base,
    userMessage: 'Agendar viagem quinta',
    modelRunner: createScriptedRunner([
      () => ({
        functionCalls: [
          {
            id: 's1',
            name: 'propose_commitment_change',
            args: { mode: 'schedule', title: 'Viagem SP', date: thursday, category: 'viagem', startTime: '09:00', endTime: '18:00' },
          },
        ],
        modelContent: {
          role: 'model',
          parts: [
            {
              functionCall: {
                id: 's1',
                name: 'propose_commitment_change',
                args: { mode: 'schedule', title: 'Viagem SP', date: thursday, category: 'viagem', startTime: '09:00', endTime: '18:00' },
              },
            },
          ],
        },
      }),
      () => ({ text: 'Card pronto para confirmar.' }),
    ]),
  });

  const committed = commitProposal(proposed.nextState, proposed.createdProposals[0].id);
  assert.equal(committed.ok, true);

  const saved1 = await serverFileGutoRepository.saveWithRevisionCheck(testUserId, committed.nextState);
  assert.equal(saved1.revision, 1);
  const saved2 = await serverFileGutoRepository.saveWithRevisionCheck(testUserId, saved1, 1);
  assert.equal(saved2.revision, 2);

  // Stale writer passing expectedRevision: 1 when server is at revision 2 MUST throw RevisionConflictError!
  await assert.rejects(
    () => serverFileGutoRepository.saveWithRevisionCheck(testUserId, saved1, 1),
    RevisionConflictError,
  );

  const reloaded = await serverFileGutoRepository.load(testUserId);
  assert.ok(reloaded);
  assert.equal(reloaded.revision, 2);
  assert.equal(
    reloaded.commitments.some((c) => c.title === 'Viagem SP' && c.date === thursday),
    true,
  );

  // Verify rejectProposal leaves no ghost commitment
  const rejected = rejectProposal(proposed.nextState, proposed.createdProposals[0].id);
  assert.equal(rejected.commitments.some((c) => c.title === 'Viagem SP'), false);

  // Cleanup test key
  const storePath = path.join(TEST_DATA_DIR, 'dupla-store.json');
  try {
    const raw = await fs.readFile(storePath, 'utf8');
    const map = JSON.parse(raw) as Record<string, unknown>;
    delete map[testUserId];
    if (Object.keys(map).length === 0) {
      await fs.rm(storePath, { force: true });
    } else {
      await fs.writeFile(storePath, JSON.stringify(map, null, 2), 'utf8');
    }
  } catch {
    // Ignore cleanup errors
  }
});

test('Scenario 6: Overdue memory follow-up triggers proactive check via unified runtime', async () => {
  const base = createInitialGutoState('2026-05-16');
  const withOldPain = {
    ...base,
    memories: [
      {
        id: 'mem-pain-old',
        category: 'limitacao' as const,
        scope: 'temporary' as const,
        status: 'active' as const,
        content: 'Dor no ombro direito',
        createdAt: '2026-05-12T08:00:00.000Z',
        followUpAfter: '2026-05-14',
        pinned: true,
        source: 'guto' as const,
      },
      ...base.memories,
    ],
  };

  const res = await runProactiveCheck({
    state: withOldPain,
    modelRunner: createScriptedRunner([
      ({ contents }) => {
        const txt = JSON.stringify(contents);
        assert.ok(txt.includes('memory_followup'));
        return {
          text: 'Como está o ombro direito hoje? Se já zerou, eu encerro essa limitação no seu perfil.',
        };
      },
    ]),
  });

  assert.equal(res.contacted, true);
  assert.ok(res.triggersEvaluated.some((t) => t.kind === 'memory_followup'));
});

test('A complete direct hydration query uses one model call and renders the official readback', async () => {
  const { verifyTurnOfficialOutcome } = await import('./guto-commands');
  const base = createInitialGutoState('2026-05-12');
  const s = { ...base, waterByDate: { ...base.waterByDate, [base.activeDate]: 425 } };
  const fn = { id: 'water-direct', name: 'get_nutrition_plan', args: { view: 'hydration', completeWithReadback: true } };
  let calls = 0;
  const result = await runGutoTurn({
    state: s,
    userMessage: 'Quanto de água entrou no registro hoje?',
    modelRunner: { async generateTurn() {
      calls += 1;
      assert.equal(calls, 1);
      return { functionCalls: [fn], modelContent: { role: 'model', parts: [{ functionCall: fn }] } };
    } },
  });
  const reply = verifyTurnOfficialOutcome({ preState: s, postState: result.nextState, turnResult: result, attempt: 1, committedRevision: 2 }).governedReply;
  assert.equal(calls, 1);
  assert.match(reply, /425 ml/);
});
