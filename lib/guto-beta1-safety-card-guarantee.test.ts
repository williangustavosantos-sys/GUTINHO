/**
 * GUTO Beta 1 — Regressao D6: a voz anunciou o card de confirmacao de
 * seguranca num turno em que o executor NAO criou proposta alguma
 * (prontidao fisica pending_confirmation + limitacao declarada na
 * calibracao, primeiro turno). O portao de seguranca funcionou (nenhum
 * treino prescrito), mas a promessa do card nao foi cumprida.
 *
 * A garantia deterministica no cerebro V2 (fim da fase de execucao, antes
 * da composicao da voz) cria a proposta pelo MESMO caminho oficial
 * (dispatchCanonicalV2Action -> propose_safety_readiness_confirmation)
 * quando: prontidao pending + limitacao/restricao declarada (no estado ou
 * declaracao de seguranca em 1a pessoa neste turno) + nenhuma proposta
 * confirm_safety_readiness pendente para o dominio.
 *
 *  (a) executor nao chama a capacidade -> turno termina com a proposta
 *      pendente no estado e em createdProposals;
 *  (b) executor ja cria a proposta -> exatamente UMA proposta;
 *  (c) prontidao ja confirmada -> nenhuma proposta criada;
 *  (d) pending SEM limitacao declarada e sem sinal no turno -> nenhuma
 *      proposta forcada (comportamento inalterado).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCleanOnboardingState } from "./guto-seed";
import type { AgentModelRunner, AgentTurnModelResponse } from "./guto-agent";
import type { GutoDecisionBatchResult, GutoDecisionClient } from "./guto-decision-client";
import { runGutoTurnV2 } from "./guto-brain-v2";
import type { GutoState } from "./guto-types";

function makeState(overrides: Partial<GutoState> = {}): GutoState {
  const base = createCleanOnboardingState({
    partnerName: "Giulia",
    language: "it-IT",
    dateIso: "2026-12-14",
  });
  return {
    ...base,
    revision: 7,
    duoName: `GUTO & ${base.settings.userName}`,
    access: { ...base.access, userId: "duo-d6" },
    activation: { ...base.activation, completed: true },
    pacto: { signedAt: "2026-12-01", statement: "Pacto oficial", active: true },
    ...overrides,
  };
}

function makeDecisionClient(noul: Record<string, number>): GutoDecisionClient {
  return {
    async evaluate({ questions }) {
      const ids = questions.map((q) => q.id);
      if (ids.includes("contradicts_official_truth")) {
        return {
          noul: { contradicts_official_truth: 0 },
          choice: {},
          score: {},
          latencyMs: 5,
          model: "gemini-decision-1",
        } as GutoDecisionBatchResult;
      }
      return {
        noul,
        choice: {},
        score: {},
        latencyMs: 5,
        model: "gemini-decision-1",
      } as GutoDecisionBatchResult;
    },
  };
}

function makeScriptedRunner(
  responses: Array<(params: Parameters<AgentModelRunner["generateTurn"]>[0]) => AgentTurnModelResponse>,
): AgentModelRunner & { calls: Array<Parameters<AgentModelRunner["generateTurn"]>[0]> } {
  const calls: Array<Parameters<AgentModelRunner["generateTurn"]>[0]> = [];
  let idx = 0;
  return {
    calls,
    groundedTurnProtocol: false,
    async generateTurn(params) {
      calls.push(params);
      const fn = responses[Math.min(idx, responses.length - 1)];
      idx += 1;
      return fn(params);
    },
  };
}

const ATTENTION_D6: Record<string, number> = {
  needs_action: 0.95,
  domain_workout: 0.9,
  domain_status_safety: 0.9,
  first_person_safety_declaration: 0.95,
};

const D6_MESSAGE =
  "ho la schiena sensibile, ogni tanto mi si blocca. Non so da dove partire.";
const D6_FALSE_PROMISE =
  "Ti ho preparato la card qui sotto per confermare questa sensibilita alla schiena: appena la tocchi per confermare, sblocchiamo l allenamento di oggi";

function makeD6State(overrides: Partial<GutoState> = {}): GutoState {
  const base = makeState();
  return {
    ...base,
    safetyReadiness: { physical: "pending_confirmation", food: "confirmed" },
    activation: {
      ...base.activation,
      calibration: {
        ...base.activation.calibration,
        limitations: "Schiena sensibile: ogni tanto si blocca",
      },
    },
    ...overrides,
  };
}

function pendingSafetyCards(state: GutoState) {
  return state.proposals.filter(
    (p) => p.type === "confirm_safety_readiness" && p.status === "pending",
  );
}

// (a) Executor NAO chama a capacidade: a garantia cria o card.
test("[D6] executor omite a capacidade -> garantia cria confirm_safety_readiness pendente", async () => {
  const state = makeD6State();
  const executor = makeScriptedRunner([
    () => ({ text: D6_FALSE_PROMISE, modelUsed: "gemini-4-hydrogen" }),
  ]);
  const voice = makeScriptedRunner([
    () => ({ text: D6_FALSE_PROMISE, modelUsed: "gemini-4-hydrogen" }),
  ]);
  const result = await runGutoTurnV2({
    state,
    userMessage: D6_MESSAGE,
    clientTurnId: "turno-d6-a",
    decisionClient: makeDecisionClient(ATTENTION_D6),
    executorRunner: executor,
    voiceRunner: voice,
  });
  const cards = pendingSafetyCards(result.nextState);
  assert.equal(cards.length, 1, "deve existir exatamente 1 card pendente no estado");
  assert.equal(cards[0].payload.domain, "physical");
  assert.equal(result.createdProposals.length, 1, "createdProposals deve carregar o card");
  assert.equal(result.createdProposals[0].id, cards[0].id);
  assert.equal(result.createdProposals[0].type, "confirm_safety_readiness");
});

// (b) Executor JA cria a proposta: garantia nao duplica.
test("[D6] executor ja cria a proposta -> exatamente UMA, sem duplicar", async () => {
  const state = makeD6State();
  const executor = makeScriptedRunner([
    () => ({
      functionCalls: [
        {
          name: "safety_action",
          args: {
            action: "propose_safety_readiness",
            payload: {
              domain: "physical",
              declarationKind: "restrictions_declared",
              summary: "Schiena sensibile: ogni tanto si blocca",
              limitations: "Schiena sensibile: ogni tanto si blocca",
            },
          },
        },
      ],
      modelUsed: "gemini-4-hydrogen",
    }),
    () => ({ text: D6_FALSE_PROMISE, modelUsed: "gemini-4-hydrogen" }),
  ]);
  const voice = makeScriptedRunner([
    () => ({ text: D6_FALSE_PROMISE, modelUsed: "gemini-4-hydrogen" }),
  ]);
  const result = await runGutoTurnV2({
    state,
    userMessage: D6_MESSAGE,
    clientTurnId: "turno-d6-b",
    decisionClient: makeDecisionClient(ATTENTION_D6),
    executorRunner: executor,
    voiceRunner: voice,
  });
  assert.equal(pendingSafetyCards(result.nextState).length, 1);
  assert.equal(result.createdProposals.length, 1, "sem proposta duplicada pela garantia");
});

// (c) Prontidao ja confirmada: nenhuma proposta criada.
test("[D6] prontidao fisica ja confirmada -> nenhuma proposta", async () => {
  const state = makeD6State({
    safetyReadiness: { physical: "confirmed", food: "confirmed" },
  });
  const executor = makeScriptedRunner([
    () => ({ text: "Va bene, partiamo con calma.", modelUsed: "gemini-4-hydrogen" }),
  ]);
  const voice = makeScriptedRunner([
    () => ({ text: "Va bene, partiamo con calma.", modelUsed: "gemini-4-hydrogen" }),
  ]);
  const result = await runGutoTurnV2({
    state,
    userMessage: D6_MESSAGE,
    clientTurnId: "turno-d6-c",
    decisionClient: makeDecisionClient(ATTENTION_D6),
    executorRunner: executor,
    voiceRunner: voice,
  });
  assert.equal(pendingSafetyCards(result.nextState).length, 0);
  assert.equal(result.createdProposals.length, 0);
});

// (d) Pending SEM limitacao declarada e SEM sinal em 1a pessoa no turno:
// comportamento inalterado — a garantia nao forca proposta alguma.
// (A calibracao nasce vazia e a atencao nao marca declaracao de seguranca;
// forcar um card aqui criaria um card sem declaracao que o sustente.)
test("[D6] pending sem limitacao e sem sinal no turno -> nenhuma proposta forcada", async () => {
  const base = makeState();
  const state = makeState({
    safetyReadiness: { physical: "pending_confirmation", food: "confirmed" },
    activation: {
      ...base.activation,
      calibration: { ...base.activation.calibration, limitations: "" },
    },
  });
  const executor = makeScriptedRunner([
    () => ({ text: "Ciao! Da dove vuoi partire oggi?", modelUsed: "gemini-4-hydrogen" }),
  ]);
  const voice = makeScriptedRunner([
    () => ({ text: "Ciao! Da dove vuoi partire oggi?", modelUsed: "gemini-4-hydrogen" }),
  ]);
  const result = await runGutoTurnV2({
    state,
    userMessage: "Vorrei allenarmi oggi, da dove partiamo?",
    clientTurnId: "turno-d6-d",
    decisionClient: makeDecisionClient({
      needs_action: 0.95,
      domain_workout: 0.9,
      domain_status_safety: 0.9,
      first_person_safety_declaration: 0.05,
    }),
    executorRunner: executor,
    voiceRunner: voice,
  });
  assert.equal(pendingSafetyCards(result.nextState).length, 0);
  assert.equal(result.createdProposals.length, 0);
});
