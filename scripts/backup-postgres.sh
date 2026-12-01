#!/bin/bash
# Backup do PostgreSQL (container do compose) com retenção.
#
# Uso:
#   ./scripts/backup-postgres.sh [dias_de_retencao]      (padrão: 7)
#
# Variáveis opcionais:
#   BACKUP_DIR  diretório de destino (padrão: ./backups)
#
# Agendamento (cron):
#   30 2 * * *  cd /caminho/do/repositorio && ./scripts/backup-postgres.sh 7 >> logs/backup.log 2>&1
#
# Formato custom do pg_dump (-Fc): já sai comprimido e permite restaurar
# tabela a tabela com pg_restore. O dump é consistente sem travar a aplicação
# (o pg_dump lê dentro de um snapshot).

set -euo pipefail

DIR="${BACKUP_DIR:-$(cd "$(dirname "$0")/.." && pwd)/backups}"
RETENTION="${1:-7}"
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="$DIR/interlinkedlog-$STAMP.dump"

mkdir -p "$DIR"

# Grava num .partial e só renomeia depois de conferir: um dump que falhou no
# meio (container parado, disco cheio) não pode ficar com cara de backup.
PARTIAL="$FILE.partial"
trap 'rm -f "$PARTIAL"' EXIT

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Gerando dump..."
docker compose exec -T postgres sh -c \
    'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' \
    > "$PARTIAL"

# pg_restore --list lê o índice do arquivo: falha se o dump estiver truncado.
docker compose exec -T postgres pg_restore --list < "$PARTIAL" > /dev/null
mv "$PARTIAL" "$FILE"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Backup criado: $FILE ($(du -h "$FILE" | cut -f1))"

DELETED=$(find "$DIR" -name 'interlinkedlog-*.dump' -mtime +"$RETENTION" -print -delete)
if [ -n "$DELETED" ]; then
    echo "Removidos por retenção ($RETENTION dias):"
    echo "$DELETED"
fi
