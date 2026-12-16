// Rotação de chaves Gemini no nível do runner (correção do Est.6): a prova
// real mostrou que, com a chave ativa sem crédito (402), o chat caía inteiro
// mesmo com outras chaves do pool servindo — o runner principal tentava os
// modelos na MESMA chave. Os runners v2 já rotacionam; este wrapper dá a
// mesma resiliência ao runner principal e ao estruturado sem tocar o loop
// do agente: em erro classificável (402/429/401-403), marca a chave como
// esgotada e tenta a próxima do pool.
import type { GoogleGenAI } from '@google/genai';
import {
  classifyKeyRotationReason,
  getGeminiServerClientForKey,
  markGeminiApiKeyDepleted,
} from './gemini-server';
import { createGeminiModelRunner, type AgentModelRunner } from './guto-agent';
import {
  createGeminiStructuredRunner,
  type GutoStructuredRunner,
} from './guto-model-provider';

export interface KeyRotationOptions {
  resolveApiKeys: () => string[];
  createClientForKey?: (key: string) => GoogleGenAI;
}

async function attemptWithKeys<T>(
  keys: string[],
  clientForKey: (key: string) => GoogleGenAI,
  run: (client: GoogleGenAI) => Promise<T>,
  canRotate: () => boolean,
  fallback: () => Promise<T>,
): Promise<T> {
  if (keys.length === 0) return fallback();
  let lastErr: unknown;
  for (const key of keys) {
    try {
      return await run(clientForKey(key));
    } catch (err) {
      const reason = classifyKeyRotationReason(err);
      if (!reason || !canRotate()) throw err;
      markGeminiApiKeyDepleted(key, reason);
      lastErr = err;
    }
  }
  throw lastErr;
}

export function createRotatingGeminiModelRunner(
  defaultClient: GoogleGenAI,
  options: KeyRotationOptions & {
    createRunner?: (client: GoogleGenAI) => AgentModelRunner;
  },
): AgentModelRunner {
  const createRunner =
    options.createRunner ?? ((c: GoogleGenAI) => createGeminiModelRunner(c));
  const clientForKey = options.createClientForKey ?? getGeminiServerClientForKey;
  return {
    groundedTurnProtocol: true,
    generateTurn: (req) =>
      attemptWithKeys(
        options.resolveApiKeys(),
        clientForKey,
        (client) => createRunner(client).generateTurn(req),
        () => true,
        () => createRunner(defaultClient).generateTurn(req),
      ),
    async generateTurnStream(req) {
      let emitted = false;
      const wrapped = {
        ...req,
        onTextDelta: (delta: string) => {
          emitted = true;
          req.onTextDelta?.(delta);
        },
      };
      return attemptWithKeys(
        options.resolveApiKeys(),
        clientForKey,
        (client) => {
          const runner = createRunner(client);
          if (!runner.generateTurnStream) throw new Error('runner sem streaming');
          return runner.generateTurnStream(wrapped);
        },
        () => !emitted,
        async () => {
          const runner = createRunner(defaultClient);
          if (!runner.generateTurnStream) throw new Error('runner sem streaming');
          return runner.generateTurnStream(wrapped);
        },
      );
    },
  };
}

export function createRotatingGeminiStructuredRunner(
  defaultClient: GoogleGenAI,
  options: KeyRotationOptions & {
    createRunner?: (client: GoogleGenAI) => GutoStructuredRunner;
  },
): GutoStructuredRunner {
  const createRunner =
    options.createRunner ?? ((c: GoogleGenAI) => createGeminiStructuredRunner(c));
  const clientForKey = options.createClientForKey ?? getGeminiServerClientForKey;
  return {
    generateStructured: (req) =>
      attemptWithKeys(
        options.resolveApiKeys(),
        clientForKey,
        (client) => createRunner(client).generateStructured(req),
        () => true,
        () => createRunner(defaultClient).generateStructured(req),
      ),
  };
}
