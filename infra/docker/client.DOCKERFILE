FROM node:22-alpine AS build
WORKDIR /app
COPY client/package*.json ./
RUN npm ci
COPY client/index.html client/vite.config.js ./
COPY client/public ./public
COPY client/src ./src
ARG VITE_API_URL=http://localhost:5000
RUN npm run build

FROM nginx:alpine
COPY infra/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
