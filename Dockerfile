# Build the web app
FROM node:26-bookworm-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY web ./web
RUN npm run build

# Runtime: server + built web app + ffmpeg (thumbnails, video info)
FROM node:26-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# TZ: "today" (daily download amounts, logs) starts at Korean midnight.
ENV NODE_ENV=production DATA_DIR=/data/db FILES_ROOT=/data/files PORT=3000 TZ=Asia/Seoul
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY --from=web /app/web/dist ./web/dist
COPY docker-entrypoint.sh /usr/local/bin/aurora-entrypoint
RUN chmod 755 /usr/local/bin/aurora-entrypoint
EXPOSE 3000
# Asks the port the site really listens on (PORT can be changed in compose, e.g. 3100 on the NAS).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# PUID/PGID (optional): run as that NAS user instead of root.
ENTRYPOINT ["/usr/local/bin/aurora-entrypoint"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.ts"]
