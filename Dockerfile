# Servidor do Treino para rodar na nuvem (Railway, Render, Fly.io, uma VPS...).
# Os dados (banco SQLite, fotos, logs) ficam em /data: monte um volume persistente ali.
#   docker build -t treino-server .
#   docker run -p 3333:3333 -v treino-data:/data --env-file server/.env treino-server
FROM node:24-bookworm-slim

# Ferramentas para compilar o better-sqlite3 caso não exista binário pronto
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
COPY PRIVACIDADE.md /app/PRIVACIDADE.md

ENV NODE_ENV=production DATA_DIR=/data PORT=3333
VOLUME /data
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "tsx", "src/index.ts"]
