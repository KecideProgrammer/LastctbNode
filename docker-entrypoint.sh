#!/bin/sh
set -e
# apply migrations if they exist, otherwise sync the schema (first run / dev)
if [ -d prisma/migrations ]; then
  npx prisma migrate deploy
else
  npx prisma db push --skip-generate
fi
exec node dist/main
