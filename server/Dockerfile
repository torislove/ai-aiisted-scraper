# ==============================================================================
# Railway-friendly server-only build (use when Railway root directory is /server)
# ==============================================================================
FROM golang:1.27-bookworm AS gosom-builder
RUN CGO_ENABLED=0 GOOS=linux go install github.com/gosom/google-maps-scraper@latest || true

FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    dumb-init \
    ca-certificates \
    python3 \
    python3-pip \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /app/bin
COPY --from=gosom-builder /go/bin/google-maps-scraper /app/bin/google_maps_scraper
RUN chmod +x /app/bin/google_maps_scraper || true

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY . .
RUN pip install --no-cache-dir --break-system-packages -r /app/python/requirements.txt

ENV PORT=8080
ENV SCRAPER_HOST=0.0.0.0
ENV NODE_ENV=production
ENV UV_THREADPOOL_SIZE=8
ENV COMPUTE_MODE=hybrid
ENV TLS_SIDECAR_URL=http://127.0.0.1:5003
ENV STORAGE_ROOT=/storage
ENV SANDBOX_USER_ID=default
ENV FREE_TRIAL_DAYS=7
ENV MEMORY_LIMIT_MB=1024
ENV NODE_OPTIONS="--max-old-space-size=768"

EXPOSE 8080

HEALTHCHECK --interval=20s --timeout=4s --start-period=10s --retries=3 \
  CMD sh -c 'curl -f http://127.0.0.1:${PORT:-8080}/api/health || exit 1'

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["sh", "-c", "(while true; do python3 -u /app/python/tls_engine.py 5003; sleep 2; done) & exec node --expose-gc /app/index.js"]
