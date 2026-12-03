#!/bin/sh
set -eu
umask 077
mkdir -p /data/private
if [ ! -f /data/routes.json ]; then
    cp /app/routes.initial.json /data/routes.json
fi
exec /app/tools-router
