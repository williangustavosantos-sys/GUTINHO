# Missão 07 — bloqueio exato (sem nova infra, sem inferência obtida)

Data: 2026-12-09 • Candidato: Gemma 4 12B oficial. Nenhuma inferência válida
foi obtida nesta missão; nada concluído sobre qualquer modelo.

## Bloqueio único e imediato: servidor MCP `colab-guto` caído

- Invoquei `open_colab_browser_connection` 2×: ambas
  `MCP stdio connection is closed`. Na Missão 06 o mesmo servidor respondeu
  (`false`/timeout); entre sessões ele morreu e o harness não o relançou.
- Intactos: `.mcp.json` do lab e binário `~/.local/bin/colab-mcp` (1.0.1).
  Nenhum log do servidor encontrado nos diretórios temporais usuais.
- **Ação mínima (uma vez, fora daqui):** recarregar/reiniciar o servidor MCP
  `colab-guto` no cliente Muse (reload de MCP do workspace). Não reinstalar.
- **Segundo gesto (humano, no navegador, uma vez):** aceitar a conexão na aba
  do Colab aberta pela ferramenta, sem conectar runtime ainda. Depois disso,
  uma única reinvocação minha deve retornar `true` e destravar os tools.

## Fontes oficiais: verificação remota impossível daqui

`curl` para huggingface.co (card Muse Glimmer 30B e `config.json` do
Gemma 4 12B) falhou com DNS não resolvido no sandbox (idem Missão 05).
Portanto **não verifiquei** VRAM do comparador nem o config do candidato.
Preciso, do lado de fora, só de dois fatos já previstos no patch:
(1) `config.json` do Gemma: `per_layer_config[].head_dim` distintos +
`quantization_config` presente ou não (decide transformers vs Unsloth);
(2) card/receita oficial do Glimmer: VRAM mínima declarada para a quantização
(eq. 30B em 4 bits ≈15 GB só de pesos, sem KV/overhead — L4 22 GB é margem
curta até prova oficial em contrário). Comparador segue **não autorizado**
para gasto; nenhum dos dois foi executado.

Triagem pela API hospedada do Gemma: bloqueada por falta de credencial
dedicada autorizada (nada herdado foi usado).

## Primeiro passo executável assim que a ponte voltar

Célula de config apenas (KBs, sem pesos) → decisão de loader da Missão 05 →
load → 1 caso → 16 casos do conjunto independente, com checkpoints em Drive
e parada por desconexão do runtime + assignments=0 confirmados. Teto vigente:
4,82 unidades operacionais, sem treino/G2. Até lá, o estado correto é
nenhum: não ligar GPU por outro caminho.
