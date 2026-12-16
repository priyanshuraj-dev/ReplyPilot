FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=5000
COPY server/package*.json ./
RUN npm ci --omit=dev && mkdir logs && chown node:node logs
COPY server/src ./src
COPY server/server.js ./
USER node
EXPOSE 5000
CMD ["node", "server.js"]
