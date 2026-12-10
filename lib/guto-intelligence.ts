import { getGeminiServerClient } from './gemini-server';
import { createGeminiModelRunner, type AgentModelRunner } from './guto-agent';
import {
  createGeminiStructuredRunner,
  type GutoEmbeddingClient,
  type GutoStructuredRunner,
} from './guto-model-provider';
import { createGeminiEmbeddingClient } from './guto-memory';

/**
 * Composicao unica da inteligencia substituivel. Rotas e scheduler
 * consomem somente estas interfaces; o provedor concreto (hoje
 * Google/Gemini) fica confinado aos adaptadores. Trocar a
 * inteligencia aprovada = trocar esta fabrica, sem tocar prompts,
 * memoria, guardas, estado ou persistencia (unicos).
 */
export interface GutoIntelligence {
  modelRunner: AgentModelRunner;
  structuredRunner: GutoStructuredRunner;
  embeddingClient: GutoEmbeddingClient;
}

export function getGutoIntelligence(): GutoIntelligence | null {
  const ai = getGeminiServerClient();
  if (!ai) return null;
  return {
    modelRunner: createGeminiModelRunner(ai),
    structuredRunner: createGeminiStructuredRunner(ai),
    embeddingClient: createGeminiEmbeddingClient(ai),
  };
}
