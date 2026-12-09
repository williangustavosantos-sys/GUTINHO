# Roteiro de regressão — Vistoria Dot `de58fa9` (Missão 04)

Candidato corrigido: ver `git log` a partir de `de58fa9` nesta raiz.
Repetir em PostgreSQL isolado e Chrome, sem Gemini, mesma disciplina de
preservação da vistoria anterior (comparar antes/depois pela autoridade
oficial; nunca escrever na cópia de controle).

| Defeito | Teste automatizado | Reteste manual esperado |
|---|---|---|
| P0 Segunda confirmação fabrica séries/histórico | `P0: repeated finalize never rewrites history...` e `P0: finalize preserves effectively declared series only` (`lib/guto-engine.test.ts`) | Concluir sem lançar séries → recarregar → tentar concluir de novo (botão desabilitado; API também não-op): histórico mantém ID, carimbo, séries declaradas, tonelagem e XP idênticos. |
| P1 Adaptação pós-conclusão | `P1: adaptation never alters a concluded session` (`lib/guto-engine.test.ts`) | Sessão concluída: controle Tempo desabilitado; API `adapt_workout_minutes`/capability recusa sem mutar duração; Percurso e sessão permanecem iguais. |
| P1 Encurtar dobra a dose | `P1: reducing duration never increases dose...` (`lib/guto-engine.test.ts`) | Sessão com 1×10@24kg/37min: reduzir para 23min mantém 1×10@24kg (nunca 2 séries nem tonelagem maior). |
| P1 Arena após saída da academia | `P1: leaving the gym reconciles auth, directory and Duo link...` (`lib/guto-dot-audit-p0.test.ts`) | Desvincular → mesma Dupla (Pacto/XP/mensagens) → Arena Semanal/Mensal da conta individual carrega (ou erro visível distinto de vazio); Coach antigo segue 403. Repetir com login novo. |
| P1 Mídia de sessão persistida | `P1 media:*` (`lib/guto-exercise-media.test.ts`); `M05 media gate:...` (`lib/guto-structural-reconciliation.test.ts`) | Missão retomada: Supino reto com barra resolve `/exercise/visuals/peito/supino_reto.mp4` e reproduz. Exercício sem mídia verificada: início e conclusão de série recusados também via API (gate server-side fail-closed), com aviso distinto de restrição física; histórico e conclusão já registrada permanecem consultáveis. Catálogo ainda carregando: início recusado até verificar. |
| P1 Estúdio não reflete pausa física | `P1: Studio coach view projects physical eligibility...` (`lib/guto-dot-audit-p0.test.ts`) | Aluna com limitação: Missão pausada/bloqueada; Estúdio exibe selo “Pausada por segurança: <exercícios>” ou “Aguardando confirmação física” ao lado do status de execução, sem chat privado. |
| P2 Revisar publica direto | Sem teste de componente (validado por `tsc`); suíte verde | Rascunho integral: “Revisar rascunho” abre prévia de dias/exercícios/séries (ou slots/totais) sem publicar; só “Publicar rascunho” dentro da revisão publica. Rascunho de carga mantém edição inline. |

Limites conhecidos nesta revisão:

- Gate de mídia fail-closed nas duas camadas (Missão 05): sem mapa do
  catálogo a UI recusa iniciar/concluir série; o servidor verifica a mídia
  física real do catálogo independentemente da API de exercícios. Pausar,
  desmarcar série, consultar histórico e conclusão já registrada seguem
  permitidos; indisponibilidade de mídia nunca vira restrição física.
- O teste de interação do P2 não foi automatizado: não há
  `@testing-library`/`jsdom` disponíveis e instalar é vedado nesta frente;
  a revisão de rascunho fica para reteste em Chrome pelo Dot (validada por
  `tsc` e pela suíte).
- Sintoma sem junta do KB de limitações é recusado como
  `PHYSICAL_CONSTRAINT` (fail-closed registrado na Missão 03).
- PostgreSQL real (3 skips) e build com fontes: reteste da coordenação
  conforme `VALIDACAO_LOCAL.md`.
