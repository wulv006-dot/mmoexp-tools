FROM node:22-alpine AS frontend
WORKDIR /src
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build && mv dist /public-build
RUN cp -R management-entry/. . && npm run build

FROM golang:1.26-alpine AS backend
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /out/tools-router .

FROM alpine:3.23 AS base
RUN apk add --no-cache ca-certificates apache2-utils \
    && addgroup -g 10001 tools && adduser -D -H -u 10001 -G tools tools \
    && mkdir -p /data/private && chown -R tools:tools /data && chmod 0700 /data/private
WORKDIR /app
COPY runtime/web/ ./web/
COPY runtime/tools-index.html ./tools-index.html
COPY static/ ./static/
COPY server/data/routes.json ./routes.initial.json
COPY deploy/config.yaml ./config.yaml
COPY --chmod=0755 deploy/start.sh ./start.sh
USER tools
EXPOSE 18888
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -q -O /dev/null http://127.0.0.1:18888/tools-hub/health || exit 1
ENTRYPOINT ["/app/start.sh"]

FROM base AS from-source
COPY --from=backend --chmod=0755 /out/tools-router /app/tools-router
COPY --from=frontend /public-build/assets/ /app/web/assets/
COPY --from=frontend /public-build/index.html /app/tools-index.html
COPY --from=frontend /src/dist/ /app/web/

FROM base AS production
COPY --chmod=0755 runtime/linux-amd64/tools-router /app/tools-router
