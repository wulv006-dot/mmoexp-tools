FROM alpine:3.24.1

RUN addgroup -g 10001 tools-router \
    && adduser -D -H -u 10001 -G tools-router tools-router

WORKDIR /app

COPY tools-router /app/tools-router
COPY route-ensure /app/route-ensure
COPY web /app/web
COPY static /app/static
COPY config.yaml /app/config.yaml
COPY routes.initial.json /app/routes.initial.json
COPY routes.ensure.json /app/routes.ensure.json
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod 0755 /app/tools-router /app/route-ensure /app/entrypoint.sh \
    && mkdir -p /data/private \
    && chown -R tools-router:tools-router /app /data

USER tools-router

EXPOSE 18888

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:18888/tools-hub/health || exit 1

ENTRYPOINT ["/app/entrypoint.sh"]
