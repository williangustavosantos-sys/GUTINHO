# Preparação Beta 1 — Cloud Run + 1 Único Job Cloud Scheduler

Este guia consolida a configuração pronta para publicação do **GUTO** no projeto **GUTINHOO** (`gen-lang-client-0549616001`, região `europe-west1`), conectando o Cloud Run diretamente à instância Cloud SQL PostgreSQL `ai-studio-651d2404` e automatizando proatividade, consolidação cognitiva e revisão REM semanal via **um único job** no Cloud Scheduler — **independentemente de qualquer navegador aberto**.

> Nenhum recurso de deploy ou job externo foi criado automaticamente. Execute somente quando autorizar a publicação.

## Arquitetura de Execução em Produção

1. **Autoridade única de dados (PostgreSQL)**:
   - O Cloud Run conecta via socket Unix nativo do Cloud SQL Auth Proxy:
     `SQL_HOST=/cloudsql/gen-lang-client-0549616001:europe-west1:ai-studio-651d2404`.
   - Com `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD` e `SQL_DB_NAME` definidos, o aplicativo lê e grava **exclusivamente** no PostgreSQL (zero dual-write em SQLite/JSON).
2. **Scale-to-zero limpo**:
   - `Dockerfile` define `GUTO_DISABLE_IN_PROCESS_SCHEDULER=true` (e o runtime também detecta `K_SERVICE` do Cloud Run), desativando o `setInterval` interno para que o serviço escale a `0` instâncias quando ocioso.
3. **Um único job Cloud Scheduler (`guto-cognitive-and-proactive-sweep`)**:
   - Agenda padrão: `*/15 * * * *` (a cada 15 minutos).
   - Alvo: `POST https://<CLOUD_RUN_URL>/api/guto/proactive/sweep`.
   - A cada disparo, o mesmo endpoint executa em sequência protegida:
     - Virada operacional das `04:00` no fuso local de cada Dupla;
     - Atualização do ciclo de vida relacional (`ACTIVE -> AT_RISK -> DECAYING -> DORMANT_PENDING_VALIDATION`);
     - Consolidação cognitiva incremental (`OWED -> MEANT persistido antes do Gemini -> LIVED / REFUSED`) + backfill incremental de embeddings `pgvector`;
     - Revisão REM semanal (`rem_review`) quando devida (a cada 7 dias);
     - Varredura proativa determinística (`$0`) respeitando silêncio noturno e deduplicação (`handledTriggerKeys`), acionando Gemini + Web Push VAPID somente diante de sinal inédito real.

## Proteções de Segurança e Concorrência do Endpoint

- **Autenticação obrigatória (Fail-Closed)**:
  - Requisições anônimas recebem `401 Unauthorized`; usuários não-Admin recebem `403 Forbidden`.
  - Aceita `X-Guto-Scheduler-Secret` / `Bearer <GUTO_SCHEDULER_SECRET>` (comparação `crypto.timingSafeEqual`, mínimo 24 caracteres), token OIDC assinado da Service Account `GUTO_SCHEDULER_SA_EMAIL` com verificação de `iss`/`aud`/`email_verified`/`exp`, ou sessão autenticada de `admin`.
- **Silêncio noturno forçado**:
  - Execuções vindas do Cloud Scheduler sempre aplicam `enforceQuietHours = true` (não podem ser burladas pelo corpo da requisição).
- **Trava distribuída anti-concorrência (`scheduler_locks`)**:
  - Antes de varrer as Duplas, o servidor adquire uma lease atômica no PostgreSQL (`scheduler_locks`, TTL de 5 minutos com recuperação automática em caso de queda). Execuções simultâneas ou sobrepostas retornam `202` com `skipped: true` (`sweep_already_in_progress`), evitando chamadas duplicadas ao Gemini e notificações repetidas.

## Perfil de Custos (Sem Surpresas)

- **Cloud SQL Developer Edition**: franquia gratuita mensal de 50 unidades de computação e 10 GB de armazenamento.
- **Cloud Scheduler**: 1 único job (franquia gratuita GCP cobre até 3 jobs por conta de faturamento).
- **Cloud Run**: `--min-instances=0` e `--max-instances=2`, cobrando apenas requisições ativas após a franquia gratuita mensal do Cloud Run.
- **Recomendação extra para produção**: migrar `SQL_PASSWORD`, `GEMINI_API_KEY`, `GUTO_AUTH_SECRET` e `GUTO_SCHEDULER_SECRET` para o **Secret Manager** (`--set-secrets`) antes de abrir o Beta 1 ao público.

## Como Executar Quando Autorizar

```bash
export SQL_DB_NAME="..."
export SQL_USER="..."
export SQL_PASSWORD="..."
export GEMINI_API_KEY="..."
export GUTO_AUTH_SECRET="$(openssl rand -hex 32)"
export GUTO_SCHEDULER_SECRET="$(openssl rand -hex 32)"

bash deploy/setup-cloud-scheduler.sh
```
