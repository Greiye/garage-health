# syntax=docker/dockerfile:1
# Web build of Garage Health, served as static files by unprivileged nginx.
# Stage 1 runs the unit tests and the Vite build; stage 2 holds only the output.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG GIT_SHA=dev
RUN echo "${GIT_SHA}" > public/version.txt && npm test && npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
ARG GIT_SHA=dev
LABEL org.opencontainers.image.source="https://github.com/Greiye/garage-health" \
      org.opencontainers.image.revision="${GIT_SHA}"
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
