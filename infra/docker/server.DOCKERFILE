
FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production

COPY server/package*.json ./

RUN npm ci --omit=dev \
    && mkdir -p logs \
    && chown -R node:node /app

COPY --chown=node:node server/src ./src
COPY --chown=node:node server/server.js ./

USER node

EXPOSE 5000

CMD ["node", "server.js"]
