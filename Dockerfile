# syntax=docker/dockerfile:1.7
# ---------- Build ----------
# Volles Node-Image: enthält python3/make/g++ für native Module (argon2, better-sqlite3)
FROM node:22-bookworm AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY shared shared
COPY server server
COPY web web
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund \
 && npm cache clean --force

# ---------- Runtime ----------
# Schlankes Image ohne Build-Werkzeuge; setpriv (util-linux) und tzdata sind enthalten
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=8085 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    TZ=Europe/Berlin \
    LOG_LEVEL=info \
    TRUST_PROXY=false \
    PUBLIC_URL=http://localhost:8085 \
    PUID=99 \
    PGID=100

WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared/package.json ./shared/package.json
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/drizzle ./server/drizzle
COPY --from=build /app/web/package.json ./web/package.json
COPY --from=build /app/web/build ./web/build
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 0755 /usr/local/bin/entrypoint.sh && mkdir -p /data

LABEL org.opencontainers.image.title="GA-Planer" \
      org.opencontainers.image.description="KNX-Gruppenadressen nach eigenen Richtlinien planen und als ETS-CSV exportieren"

EXPOSE 8085
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8085)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Der Entrypoint richtet /data für PUID/PGID ein und startet die App dann als Nicht-Root-User.
# Node läuft als PID 1 und beendet sich bei SIGTERM sauber (eigene Signal-Handler).
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "server/dist/index.js"]
