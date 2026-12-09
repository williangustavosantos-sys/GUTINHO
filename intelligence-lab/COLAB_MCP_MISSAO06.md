# Missão 06 — Colab MCP (colab-guto): conexão, teste e caminho autônomo G1

Data: 2026-12-09 • Mesma sessão, sandbox mantido. Nenhuma célula executada,
nenhum runtime provisionado, nenhuma unidade consumida, nenhum dado real aberto.

## 1. O que foi verificado (evidência real)

- `.mcp.json` do laboratório (263 B, sem segredos): servidor `colab-guto` →
  `~/.local/bin/colab-mcp`, timeouts 30 s/900 s. Pacote local:
  `colab-mcp 1.0.1` (uv tool), FastMCP 2.14.5, proxy de sessão via websocket.
- Invoquei `open_colab_browser_connection` **duas vezes** nesta sessão:
  1ª retornou **`false`**; 2ª **expirou no cliente**. Nenhuma ferramenta
  dinâmica de notebook apareceu na minha lista de ferramentas chamáveis.
- Pelo fonte do servidor (`session.py`): a ferramenta abre o navegador em
  `colab.google.com/<scratch>#mcpProxyToken=…&mcpProxyPort=…` e aguarda **60 s**
  o frontend conectar; só então o middleware emite `tools/list_changed` e os
  tools de edição/execução do notebook são destravados no cliente.

## 2. Aceite humano necessário (exatamente isto)

1. Uma aba do Colab (scratch da ponte MCP) deve ter sido aberta pelo servidor
   no navegador padrão do Mac. Se não abriu, avise nesta conversa.
2. Nessa aba: estar logado na conta das unidades; aguardar o notebook carregar
   por completo; aceitar qualquer prompt de conexão MCP se a UI mostrar um;
   **não** clicar em Conectar nem executar célula (runtime não é necessário
   para leitura/edição de células e conectá-lo pode alocar VM).
3. Manter a aba aberta e responder aqui: **"conectado"** (ou dizer o que a aba
   mostra). Eu re-invoco `open_colab_browser_connection`: se o frontend já
   estiver ligado, ela retorna `true` na hora; as ferramentas dinâmicas devem
   surgir (podem aparecer só no turno seguinte, via `list_changed`).
4. Se a aba não tiver a ponte (token novo a cada invocação), diga e eu invoco
   de novo com você olhando a aba durante a janela de 60 s.

## 3. Teste de leitura/edição (assim que conectar; zero execução)

Notebook mínimo preparado: `mcp_connectivity_test.ipynb` (1 markdown + 1 código
inerte). No notebook aberto (scratch ou este arquivo, conforme a aba):
ler as células → editar só o texto de uma célula → reler para conferir →
não salvar execução, não rodar, não conectar runtime. Se a UI do scratch não
permitir abrir arquivo local, o teste vale sobre o scratch em si.

## 4. Caminho para eu operar o G1 autonomamente pelo navegador

Com os tools dinâmicos confirmados (nomes reais só aparecem pós-conexão), a
execução G1 vira um notebook dirigido por células, sem ponte manual:
célula de setup (versões pinadas registradas) → validação de config
(decisão transformers/unsloth da Missão 05) → load →
avaliação com checkpoints no Drive (`google.colab.drive.mount`, API
colabtools) → leitura dos resultados pelas saídas/arquivos. Custo: painel de
unidades do runtime + `WallBudget` do script lean dentro da célula; parada
dura = desconectar o runtime (tool de runtime do MCP, se exposta, ou ação do
operador/CLI fora do sandbox) e confirmar assignments=0 antes de declarar fim.
Referências oficiais por papel: **colabtools** (`google.colab.ai`: Drive,
files, runtime no VM), **google-tunix** (pós-treino — só futuro LoRA, fora do
G1), **gemma-cookbook** (exemplos de load/chat Gemma para conferir o loader).
Nada disso foi instalado; são leitura de desenho, não dependência nova.

## 5. Compatibilidade e limites honestos

- Cliente: o README do pacote exige cliente local com suporte a
  `notifications/tools/list_changed` (cita Gemini CLI/Claude Code/Windsurf).
  Nesta sessão Muse o servidor está configurado e responde (ferramenta
  injetada chamável), mas o recebimento das ferramentas dinâmicas **ainda não
  foi observado** — depende do aceite do item 2 e pode exigir um turno novo.
- Sandbox mantido não impede o MCP: o servidor roda fora do sandbox pelo
  harness; quem bloqueou o CLI Colab foi keychain/log locais, não esta ponte.
- Desbloqueio para o G1 autônomo = conexão `true` + tools dinâmicas visíveis
  + teste de edição sem execução aprovado acima. Sem isso, o caminho continua
  sendo o operador externo da Missão 05 — sem misturar os dois.
