#!/bin/sh
# Выполняется при каждом старте контейнера web, затем запускает команду из CMD
set -e

python manage.py collectstatic --noinput

exec "$@"
