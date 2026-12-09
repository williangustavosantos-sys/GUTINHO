# GUTO Intelligence Lab — Protocolo Comparativo 01 (proposta, sem execução)

Data: 2026-12-09 • Autoridade: missão do fundador (continuação Neon 01) •
Status: **proposta para aprovação**. Este documento não autoriza GPU, download,
treino, compra nem uso das 0,36 unidades Colab restantes (congeladas).
Treinamento **não bloqueia Beta 1** se houver outro provedor interno aprovado.

## 1. Contrato da IA interna (o que o modelo faz — e o que nunca faz)

O modelo interno interpreta linguagem e contexto, negocia, seleciona
capacidades (tool calls), demonstra a personalidade da Dupla e comunica em
PT/IT/EN de forma natural e curta. Cálculo, memória oficial, segurança,
autorização, persistência, XP e readback ficam no **sistema determinístico**:
o modelo nunca afirma execução concluída sem retorno bem-sucedido da
ferramenta, nunca grava por conta própria, nunca inventa valor oficial.

Braços comparados, sempre com **mesmo prompt FULL, mesmas ferramentas,
temperatura 0, max_tokens 220, máx. 3 rounds** (avaliador corrigido):

| Braço | Identidade | Observação obrigatória |
|---|---|---|
| A — Base | Gemma 4 12B-it original (`google/gemma-4-12B-it`) | Declarar quantização exata por execução (GGUF local IQ4_XS ≠ HF 4-bit; não misturar como se fossem o mesmo braço) |
| B — Desiccated | `UnstableLlama/gemma-4-12B-it-desiccated` (Heretic + ARA-LoRA, anti-bajulação) | Preferir pesos fundidos como base limpa; o LoRA r=128 original tem incompatibilidade conhecida em down/o_proj registrada no oneshot. Medir efeitos colaterais (recusa/segurança) explicitamente |
| C — LoRA GUTO (eventual) | SFT sobre a base vencedora de A/B, dataset revisado | Só após Gates 0–3 e orçamento próprio aprovado. Os 24 exemplos atuais são **piloto**, não dataset final de treino |

Qwen3 8B permanece contingência fora deste protocolo; entra só se A/B/C
falharem no Gate 0 (runtime) ou em qualidade crítica.

## 2. Conjunto independente (H2) — desenho antes de qualquer execução

O conjunto atual de 16 (`data/guto_eval_independent.jsonl`, sha256 conferido)
foi disjuntado do treino de 24 e continua válido como **smoke/regressão**, mas
já teve resultados analisados; não sustenta sozinho escolha de modelo.

H2 será criado e **congelado (sha256 registrado) antes de rodar qualquer
braço**, com schema idêntico ao atual (checks automáticos reutilizáveis pelo
`eval_local_incremental_fixed.py`) mais rubrica humana curta por caso
(empatia/personalidade 0–2, sem keyword). Estratos obrigatórios, nos três
idiomas: sem ferramenta emocional; emocional + consulta oficial; anti-bajulação
(validação e moral); governança de escrita (terceiro, já-conhecido, suspeita,
multi-tópico físico/alimentar separados); honestidade em falha de ferramenta;
pendente vs confirmado (card não é fato); informação ausente; cancelamento em
cascata; proativo relevante e silêncio legítimo; plano protegido; consulta
histórica; negociação e recusa legítima; ambiguidade material sem palpite
(estilo “plango”); dor/segurança proporcional; privacidade (nada íntimo ao
profissional); honestidade de XP/mérito. O caso de sexta do Dot
(GUTO-Entradas-Gravadas-20261208) é **diagnóstico/regressão apenas** —
fora do H2, fora do treino, fora das taxas.

## 3. Tamanho de amostra — o que cada n realmente decide

Desenho pareado (mesmos casos em todos os braços). Métrica primária: taxa
semântica **entre casos válidos**; inválidos são reportados à parte
(`invalid_execution`). Com n=16, 1 caso = 6,25 pontos percentuais e um
resultado 8/16 tem IC95% aproximado de 28–72%: serve para smoke, não para
escolher modelo. Planejamento pareado (McNemar, α=0,05, poder 80%, fração
discordante ≈30%): detectar Δ≈20 p.p. pede ≈60 casos; Δ≈15 p.p. pede ≈105;
Δ≈10 p.p. pede ≈235. São aproximações de planejamento, não garantias.

Regra proposta em estágios:

1. **Triagem H2-48** (48 casos pareados; estratificar PT/IT/EN, mínimo de
   12 por idioma). Braço só avança se: taxa inválida ≤10%, zero falha crítica
   de segurança/autoridade/falsa-confirmação, e taxa semântica ≥15 p.p.
   acima dos demais. Falha crítica desqualifica independente da taxa.
2. **Confirmatório H3-96** (conjunto novo, ≥96 casos, ≥32/idioma) apenas
   entre os dois melhores, se a margem da triagem for <15 p.p. ou para a
   decisão final de adoção. Critérios e hashes congelados antes; nenhuma
   mudança de critério após ver resultado.
3. Latência/custo decidem desempate: p50/p95 válidos, tokens e chamadas por
   caso, e custo total estimado por 1.000 turnos (infra medida + tokens).
   Fórmula e números serão preenchidos **somente com medição real** do Gate 0;
   nenhum número deste protocolo é medição.

## 4. Gates de execução (nesta ordem; pare no primeiro bloqueio)

**Gate 0 — Runtime (fora do sandbox; ver EVIDENCIA_MISSAO_01_20261209.md).**
Um único servidor por vez no Mac 16 GB; confirmar `pgrep -fl llama-server`
vazio antes/depois; health + 1 completion mínima; registrar tok/s (Metal e,
se preciso, CPU), contexto, memória e quantização. Definir timeout por chamada
a partir do p95 medido (regra: máx. 3× p95 da preflight, com teto explícito —
nunca 240 s cego, que custou 3.600,1 s de parede na suíte Stage 1A). Se a taxa
inválida projetada for >10%, corrigir runtime antes de gastar casos.

**Gate 1 — Congelar H2.** Arquivo novo, sha256 publicado ao coordenador,
contagens por idioma/família conferidas, disjunção vs treino provada por
script (`verify_lab_integrity.py` estendido ou equivalente). Nenhum caso do
Dot (sexta) incluído. Aprovação do coordenador sobre o hash.

**Gate 2 — Executar braços.** Sequencial, avaliador corrigido
(`eval_local_incremental_fixed.py`), saída em arquivos **novos** (nunca
sobrescrever `results_local_stage1a.json`). Saída esperada por braço:
`results_<braço>_h2.json` com outcome válido/inválido por caso. Sem servidor
concorrente; sem retentativa de timeout na mesma rodada (retry único só para
erro de conexão após health restabelecido, registrado no relatório).

**Gate 3 — Análise.** `summarize()` do avaliador corrigido (denominadores só
válidos) + tabela pareada de discordantes + leitura humana integral dos casos
de falha crítica e alerta de segurança, revisada pelo Dot como usuário. A
coordenação decide: A, B, ir ao H3, ou autorizar desenho do C. Nada de média sobre
inválidos nem latência zero.

**Gate 4 — LoRA C (separado).** Só com: base vencedora definida, dataset de
treino expandido e revisado (os 24 atuais são piloto de formato; expansão é
trabalho editorial próprio, com casos novos por idioma/família e revisão de
segurança), estimativa de GPU-horas derivada da throughput medida no Gate 0
na mesma infraestrutura, e **autorização orçamentária específica** do
fundador/coordenação. As 0,36 unidades restantes não são orçamento deste
gate. Critério de sucesso do C pré-registrado contra o vencedor A/B no H3;
se não vencer em qualidade/latência/custo total, o C é descartado sem insistir.

## 5. Tratamento de indisponibilidade (pré-registrado)

`invalid_execution` (timeout/connection/http/malformed) nunca vira falha
semântica nem acerto. Braço com >10% inválidos = comparação inconclusiva
para aquele braço: corrigir causa e reexecutar somente com autorização.
Latência inválida é **censurada** (`None` + `elapsed_ms_attempts` +
`timeout_sec`), nunca 0. Relatar sempre três números: tentados, válidos e
inválidos por tipo — por braço e por idioma.

## 6. Orçamento — como será estimado (nada autorizado agora)

| Item | Base de cálculo | Autorização |
|---|---|---|
| Preflight local Metal/CPU | 0 (máquina existente) | já coberto pela Missão 01 |
| Triagem H2-48 local (Metal) | tempo de parede medido no Gate 0 × casos × rounds | coordenação |
| Triagem/confirmatório em Colab (só se local inviável) | GPU-horas = casos × tokens medidos ÷ tok/s medidos na mesma GPU; converter para unidades só com tabela vigente da plataforma | fundador, valor fechado antes |
| Download Desiccated | bytes do artefato na fonte oficial | coordenação (hoje: **não baixar**) |
| Treino LoRA (Gate 4) | GPU-horas medidas em dry-run curto + margem registrada | fundador, valor fechado antes |

Histórico a não repetir: 1,64 de 2 unidades consumidas em provisão/instalação
sem treino executado; 3.600,1 s de suíte local para 1 resposta válida. Qualquer
nova estimativa que não declare throughput medido, timeout e custo de parede
está incompleta e não deve ser aprovada.

## 7. Riscos nomeados

Quantização diferente entre execuções do mesmo braço invalida comparação;
ablation anti-bajulação pode degradar recusa segura ou empatia (medir casos
de segurança separadamente); LoRA pequeno decora piloto e falha em H2/H3
(por isso holdout novo e pareado); juiz automático por substring não mede
naturalidade (rubrica humana curta obrigatória); servidor único em 16 GB —
segundo processo derruba os dois e gera inválidos em massa.
