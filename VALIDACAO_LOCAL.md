# Validação local isolada — PostgreSQL sintético e build

Procedimento mínimo para a coordenação validar o candidato
`GUTINHO-beta1-consolidacao` sem tocar o cluster PostgreSQL da Dupla,
sem credenciais reais e sem instalar nada além do já presente
(`initdb`, `pg_ctl`, `createdb`, `psql`, `node_modules` com `drizzle-kit`).

## 1. PostgreSQL sintético isolado (porta 55432)

Os 3 testes reais de PostgreSQL são:

- `lib/guto-structural-reconciliation.test.ts` — "PostgreSQL: a fresh safety
  card survives reload..." (pula sem `SQL_HOST`/`SQL_DB_NAME`);
- `lib/guto-transversal-contracts.test.ts` — "Real PostgreSQL (Areas 3 & 4)..."
  e "Integrated End-to-End Journey on Real PostgreSQL..."
  (pulam sem `isCloudSqlConfigured()`: `SQL_HOST`, `SQL_USER`,
  `SQL_PASSWORD`, `SQL_DB_NAME` — configuração parcial é erro fail-closed).

O esquema oficial é declarativo em `src/db/schema.ts` (Drizzle `pgTable`);
não há `CREATE TABLE` no código de runtime. A aplicação do esquema é
`drizzle-kit push` com `src/db/drizzle.config.ts`
(exige `SQL_ADMIN_USER`/`SQL_ADMIN_PASSWORD`).

```sh
cd /Users/williandossantos/Projects/GUTINHO-beta1-consolidacao

export PGWORK="$(mktemp -d /tmp/guto-pg02.XXXXXX)"
export PGSOCK="$PGWORK/sock"; mkdir -p "$PGSOCK"
export PGPORT=55432
export SYNTH_USER=guto_synth_admin
export SYNTH_DB=guto_ember02_synth

initdb -D "$PGWORK/data" -A trust -U "$SYNTH_USER" --no-instructions
pg_ctl -D "$PGWORK/data" -l "$PGWORK/pg.log" \
  -o "-k $PGSOCK -p $PGPORT -c listen_addresses=127.0.0.1" start
createdb -h 127.0.0.1 -p "$PGPORT" -U "$SYNTH_USER" "$SYNTH_DB"

# Esquema oficial (push a partir de src/db/schema.ts)
SQL_HOST=127.0.0.1 SQL_PORT=$PGPORT SQL_DB_NAME=$SYNTH_DB \
SQL_ADMIN_USER=$SYNTH_USER SQL_ADMIN_PASSWORD=synth-ephemeral \
SQL_USER=$SYNTH_USER SQL_PASSWORD=synth-ephemeral \
./node_modules/.bin/drizzle-kit push --config=src/db/drizzle.config.ts

# Os 3 testes reais (credencial efêmera, banco sintético descartável)
SQL_HOST=127.0.0.1 SQL_PORT=$PGPORT SQL_DB_NAME=$SYNTH_DB \
SQL_USER=$SYNTH_USER SQL_PASSWORD=synth-ephemeral \
node --import tsx --test \
  lib/guto-structural-reconciliation.test.ts \
  lib/guto-transversal-contracts.test.ts
# Esperado: 0 skipped nos testes PostgreSQL (3 execuções reais).

# Teardown completo
pg_ctl -D "$PGWORK/data" stop
rm -rf "$PGWORK"
```

Notas de segurança:

- Nunca usar o serviço brew `postgresql@16` nem qualquer banco da Dupla;
  tudo roda no cluster temporário acima, com autenticação `trust` local e
  senha efêmera.
- `NODE_ENV=production` com configuração parcial lançará erro fail-closed
  de propósito; com as cinco variáveis SQL completas o comportamento é o
  mesmo em qualquer `NODE_ENV`.
- Dentro do sandbox atual esta etapa falha em `initdb` (`shmget` EPERM);
  executar fora do sandbox, como acima.

## 2. Build com cache de fontes (sem alterar design)

`next/font/google` baixa DM Sans, JetBrains Mono e Plus Jakarta Sans na
primeira build com rede; o cache fica em `.next/cache` e é reutilizado nas
builds seguintes. Sem cache prévio válido, a build offline falha por DNS —
não remover fontes nem o design para contornar.

```sh
cd /Users/williandossantos/Projects/GUTINHO-beta1-consolidacao
npm run build   # primeira vez: requer rede (Google Fonts); depois usa .next/cache
```

Fora do sandbox (rede liberada), o comando acima é a validação de build.

Nota 2026-12-10 (consolidação): antes do `drizzle-kit push`, criar as
extensões no cluster sintético — sem isso o push falha com
`type "vector" does not exist` e o índice trigram não é criado:

```sh
psql -h 127.0.0.1 -p "$PGPORT" -U "$SYNTH_USER" -d "$SYNTH_DB" \
  -c 'CREATE EXTENSION IF NOT EXISTS vector;' \
  -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm;'
```
