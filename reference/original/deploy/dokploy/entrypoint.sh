#!/bin/sh
set -eu

umask 077
mkdir -p /data/private

if [ ! -f /data/routes.json ]; then
  cp /app/routes.initial.json /data/routes.json
fi

if [ ! -f /data/private/admin-credentials.json ]; then
  if [ -f /app/admin-credentials.initial.json ]; then
    cp /app/admin-credentials.initial.json /data/private/admin-credentials.json
  fi
fi

if [ -f /data/private/admin-credentials.json ]; then
  chmod 0600 /data/private/admin-credentials.json
fi

# 一次性配置迁移：把活动页路由（FC-27）从历史代理配置对齐为静态挂载。
# 仅在首次启动执行一次，之后通过标记文件跳过，避免覆盖管理后台的人工调整。
if [ -f /app/route-ensure ] && [ -f /app/routes.ensure.json ] && [ -f /data/routes.json ] && [ ! -f /data/.route-ensure.fc27 ]; then
  /app/route-ensure /app/routes.ensure.json /data/routes.json && touch /data/.route-ensure.fc27 || true
fi

exec /app/tools-router
