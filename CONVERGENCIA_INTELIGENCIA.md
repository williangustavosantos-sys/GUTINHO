# Convergência da inteligência — caminho do checkpoint candidato

Decisão do fundador (09/12): a inteligência especializada validada no
laboratório é parte da entrega do Beta 1, não substituição futura.
Este documento registra a fronteira já preparada no candidato e o
caminho concreto para plugar o checkpoint quando ele estiver pronto.
Nada aqui promove candidato nem altera o circuito semântico congelado.

## Fronteira entregue (validada por testes sintéticos)

- Geração conversacional: interface normalizada `GutoModelRunner` em
  `lib/guto-model-provider.ts` (mensagens, ferramentas, tool results,
  uso e erros com tipos próprios). O loop do agente continua usando
  `AgentModelRunner`; `asAgentModelRunner` liga qualquer runner
  normalizado ao loop sem tocar prompts, seleção semântica ou guardas.
  O caminho de produção segue `createGoogleGutoModelRunner` →
  `createGeminiModelRunner` (fallback/timeout inalterados).
- Geração estruturada (JSON): `GutoStructuredRunner`, separada da
  conversacional. Interpretação alimentar (`lib/guto-food-safety.ts`)
  já roda pelo adaptador Gemini; a consolidação cognitiva aceita
  `structuredRunner` opcional (default preserva as chamadas diretas
  atuais, com rollback idêntico).
- Embeddings: `GutoEmbeddingClient` separada, com
  `GUTO_EMBEDDING_DIMENSIONS = 768`. O adaptador Gemini preserva
  modelos, fallback, cache e vetores existentes — nenhuma reindexação.
  Falhas permanecem fail-closed: erro classificado
  (`quota_exhausted`/`unavailable`/`timeout`/`validation`),
  sem fallback externo silencioso e sem mutação oficial.

## Como plugar o checkpoint do laboratório depois

1. Revisar o adaptador do lab
   (`guto-intelligence-lab/guto-experimental-provider.ts` já revisado:
   tipos `Experimental*` mapeiam 1:1 para os tipos normalizados;
   nenhuma dependência além de `fetch`).
2. No candidato, adicionar `createLabGutoModelRunner(config)` em
   `lib/guto-model-provider.ts` ao lado do adaptador Google,
   implementando `GutoModelRunner.generateTurn` com a conversão
   OpenAI-compatível do lab (mensagens → `chat/completions`,
   declarações → `tools`, tool results → mensagens `tool`).
3. Na composição (rotas em `app/api/guto/**`, scheduler), trocar a
   construção do runner por uma factory única que escolhe
   Google vs. lab por configuração explícita; embeddings só trocam
   atrás de `GutoEmbeddingClient` com as mesmas 768 dimensões se o
   checkpoint gerar vetores no mesmo espaço — caso contrário, os
   vetores existentes ficam intocados e o cliente novo é aditivo.
4. Revalidar: dois runners sintéticos (atual), laboratório local
   (sem rede paga) com os mesmos roteiros de
   `lib/guto-model-provider.test.ts`, suíte completa e reteste do Dot.

## Restante explícito (não feito nesta frente)

- A consolidação cognitiva mantém o caminho Gemini direto como
  default; o parâmetro `structuredRunner` é o ponto de troca.
- Nenhum runner de laboratório foi importado ou executado aqui;
  `dot/*` e worktrees sujos foram apenas conferidos em leitura
  (divergentes do candidato; nenhum cherry-pick automático).
