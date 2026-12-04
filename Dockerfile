# ---- Interfaz (React + Vite)
FROM node:22-alpine AS web
WORKDIR /app
COPY server/src/logic ./server/src/logic
COPY web/package*.json ./web/
RUN cd web && npm ci
COPY web ./web
RUN cd web && npm run build

# ---- Servidor (Fastify)
FROM node:22-alpine
ENV NODE_ENV=production WEB_DIR=/app/web/dist PORT=3000 FOTOS_DIR=/datos/fotos TZ=America/Bogota
RUN apk add --no-cache tzdata && mkdir -p /datos/fotos && chown -R node:node /datos
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/src ./src
COPY --from=web /app/web/dist /app/web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/api/salud || exit 1
CMD ["node", "src/index.js"]
