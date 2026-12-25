FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=ca,target=/tmp/ca.crt \
    NODE_EXTRA_CA_CERTS=/tmp/ca.crt npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS prod
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=ca,target=/tmp/ca.crt \
    NODE_EXTRA_CA_CERTS=/tmp/ca.crt npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 3000
USER node
# no HEALTHCHECK here: Kubernetes ignores it and uses the probes from the YAML
CMD ["node", "dist/main"]
