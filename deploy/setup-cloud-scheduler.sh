#!/usr/bin/env bash
# ==============================================================================
# GUTO Beta 1 — Preparação Cloud Run + 1 único Job Cloud Scheduler (GUTINHOO)
# ==============================================================================
# IMPORTANTE:
# - Este script NÃO é executado automaticamente pelo aplicativo.
# - Revise as variáveis abaixo e execute manualmente apenas quando aprovar a publicação.
# - Projeto alvo: gen-lang-client-0549616001 (GUTINHOO) | Região: europe-west1
# - Cloud SQL alvo: gen-lang-client-0549616001:europe-west1:ai-studio-651d2404
# - Cloud Scheduler: 1 único job (franquia gratuita GCP inclui 3 jobs/mês por conta).
# ==============================================================================

set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gen-lang-client-0549616001}"
REGION="${REGION:-europe-west1}"
SERVICE_NAME="${SERVICE_NAME:-guto-beta1}"
CLOUDSQL_INSTANCE="${CLOUDSQL_INSTANCE:-gen-lang-client-0549616001:europe-west1:ai-studio-651d2404}"
SCHEDULER_JOB_NAME="${SCHEDULER_JOB_NAME:-guto-cognitive-and-proactive-sweep}"
SCHEDULER_SA_NAME="${SCHEDULER_SA_NAME:-guto-scheduler-invoker}"
SCHEDULER_SCHEDULE="${SCHEDULER_SCHEDULE:-*/15 * * * *}"
SCHEDULER_TIMEZONE="${SCHEDULER_TIMEZONE:-America/Sao_Paulo}"

# Preencha antes de executar (ou exporte no shell — nunca commite segredos no Git!)
: "${SQL_DB_NAME:?Defina SQL_DB_NAME}"
: "${SQL_USER:?Defina SQL_USER}"
: "${SQL_PASSWORD:?Defina SQL_PASSWORD}"
: "${GEMINI_API_KEY:?Defina GEMINI_API_KEY}"
: "${GUTO_AUTH_SECRET:?Defina GUTO_AUTH_SECRET (>= 24 chars)}"
: "${GUTO_SCHEDULER_SECRET:?Defina GUTO_SCHEDULER_SECRET (>= 24 chars)}"

SCHEDULER_SA_EMAIL="${SCHEDULER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

echo "1) Configurando projeto ativo: ${PROJECT_ID}"
gcloud config set project "${PROJECT_ID}"

echo "2) Garantindo Service Account dedicada do Cloud Scheduler (OIDC)"
gcloud iam service-accounts describe "${SCHEDULER_SA_EMAIL}" >/dev/null 2>&1 || \
  gcloud iam service-accounts create "${SCHEDULER_SA_NAME}" \
    --display-name="GUTO Cloud Scheduler Invoker"

echo "3) Publicando serviço Cloud Run com Cloud SQL Auth Proxy nativo e scale-to-zero"
gcloud run deploy "${SERVICE_NAME}" \
  --source . \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 0 \
  --max-instances 2 \
  --memory 1Gi \
  --cpu 1 \
  --timeout 300 \
  --add-cloudsql-instances "${CLOUDSQL_INSTANCE}" \
  --set-env-vars "SQL_HOST=/cloudsql/${CLOUDSQL_INSTANCE},SQL_DB_NAME=${SQL_DB_NAME},SQL_USER=${SQL_USER},SQL_PASSWORD=${SQL_PASSWORD},GEMINI_API_KEY=${GEMINI_API_KEY},GUTO_AUTH_SECRET=${GUTO_AUTH_SECRET},GUTO_SCHEDULER_SECRET=${GUTO_SCHEDULER_SECRET},GUTO_SCHEDULER_SA_EMAIL=${SCHEDULER_SA_EMAIL},GUTO_DISABLE_IN_PROCESS_SCHEDULER=true"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --region "${REGION}" --format='value(status.url)')"
echo "   Cloud Run URL: ${SERVICE_URL}"

echo "4) Atualizando APP_URL e GUTO_SCHEDULER_AUDIENCE no Cloud Run"
gcloud run services update "${SERVICE_NAME}" \
  --region "${REGION}" \
  --update-env-vars "APP_URL=${SERVICE_URL},GUTO_SCHEDULER_AUDIENCE=${SERVICE_URL}"

echo "5) Criando ou atualizando O ÚNICO job Cloud Scheduler (proatividade + consolidação cognitiva + REM)"
if gcloud scheduler jobs describe "${SCHEDULER_JOB_NAME}" --location "${REGION}" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "${SCHEDULER_JOB_NAME}" \
    --location "${REGION}" \
    --schedule "${SCHEDULER_SCHEDULE}" \
    --time-zone "${SCHEDULER_TIMEZONE}" \
    --uri "${SERVICE_URL}/api/guto/proactive/sweep" \
    --http-method POST \
    --headers "Content-Type=application/json,X-Guto-Scheduler-Secret=${GUTO_SCHEDULER_SECRET}" \
    --message-body '{}' \
    --oidc-service-account-email "${SCHEDULER_SA_EMAIL}" \
    --oidc-token-audience "${SERVICE_URL}" \
    --attempt-deadline 300s
else
  gcloud scheduler jobs create http "${SCHEDULER_JOB_NAME}" \
    --location "${REGION}" \
    --schedule "${SCHEDULER_SCHEDULE}" \
    --time-zone "${SCHEDULER_TIMEZONE}" \
    --uri "${SERVICE_URL}/api/guto/proactive/sweep" \
    --http-method POST \
    --headers "Content-Type=application/json,X-Guto-Scheduler-Secret=${GUTO_SCHEDULER_SECRET}" \
    --message-body '{}' \
    --oidc-service-account-email "${SCHEDULER_SA_EMAIL}" \
    --oidc-token-audience "${SERVICE_URL}" \
    --attempt-deadline 300s
fi

echo "Concluído! Para testar manualmente uma execução autenticada:"
echo "  gcloud scheduler jobs run ${SCHEDULER_JOB_NAME} --location ${REGION}"
