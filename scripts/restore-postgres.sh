#!/bin/bash
# Restauração do backup PostgreSQL no container do compose.
#
# Uso:
#   ./scripts/restore-postgres.sh backups/interlinkedlog-20261201-020000.dump [banco]
#
# Restaura primeiro num banco temporário. Só quando a restauração termina sem
# erro o banco de destino é trocado por ele — uma falha no meio deixa o banco
# atual intacto e a aplicação no ar.
#
# Sem o segundo argumento o destino é o banco da aplicação: na troca, backend e
# worker param e voltam em seguida, e o boot aplica as migrations que faltarem.
# Recriar o banco (e não só limpar com --clean) é o que torna o rollback
# seguro: um dump anterior a uma migration nova não deixa para trás as tabelas
# dela, que o migrate do próximo boot tentaria criar de novo.
#
# Com o segundo argumento restaura num banco separado, para validar o backup
# sem tocar nos dados em uso. Confira as contagens:
#
#   ./scripts/restore-postgres.sh backups/interlinkedlog-xxx.dump interlinkedlog_restore
#   docker compose exec postgres psql -U interlinked -d interlinkedlog_restore \
#     -c "SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname"

set -euo pipefail

FILE="${1:?Uso: ./scripts/restore-postgres.sh backups/interlinkedlog-YYYYMMDD-HHMMSS.dump [banco]}"
TARGET="${2:-}"
APP_DB=false

if [ ! -f "$FILE" ]; then
    echo "ERRO: arquivo não encontrado: $FILE" >&2
    exit 1
fi

# O arquivo é um dump válido? (antes de mexer em qualquer coisa)
docker compose exec -T postgres pg_restore --list < "$FILE" > /dev/null

if [ -z "$TARGET" ]; then
    TARGET=$(docker compose exec -T postgres sh -c 'printf %s "$POSTGRES_DB"')
    APP_DB=true
fi
STAGING="${TARGET}__restore"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Restaurando $FILE num banco temporário ($STAGING)..."
docker compose exec -T -e STAGING="$STAGING" postgres sh -c \
    'dropdb -U "$POSTGRES_USER" --if-exists --force "$STAGING" && createdb -U "$POSTGRES_USER" "$STAGING"'
if ! docker compose exec -T -e STAGING="$STAGING" postgres sh -c \
    'exec pg_restore -U "$POSTGRES_USER" -d "$STAGING" --no-owner --single-transaction --exit-on-error' \
    < "$FILE"; then
    docker compose exec -T -e STAGING="$STAGING" postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "$STAGING"'
    echo "ERRO: a restauração falhou; $TARGET não foi alterado." >&2
    exit 1
fi

if [ "$APP_DB" = true ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Parando backend e worker para a troca..."
    docker compose stop backend worker
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Trocando $TARGET pelo banco restaurado..."
docker compose exec -T -e TARGET="$TARGET" -e STAGING="$STAGING" postgres sh -c \
    'dropdb -U "$POSTGRES_USER" --if-exists --force "$TARGET" && psql -U "$POSTGRES_USER" -d postgres -qc "ALTER DATABASE \"$STAGING\" RENAME TO \"$TARGET\""'

if [ "$APP_DB" = true ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Subindo backend e worker (o boot roda as migrations que faltarem)..."
    docker compose start backend worker
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Restauração concluída."
