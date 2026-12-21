FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production

COPY package*.json ./

RUN npm ci --omit=dev \
    && mkdir -p logs \
    && chown -R node:node /app

COPY --chown=node:node main.js ./
COPY --chown=node:node config ./config
COPY --chown=node:node models ./models
COPY --chown=node:node tasks ./tasks
COPY --chown=node:node utils ./utils

USER node

EXPOSE 10000

CMD ["node", "main.js"]
