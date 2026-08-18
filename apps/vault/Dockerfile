# syntax=docker/dockerfile:1

FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/vault ./apps/vault
COPY packages/admin-core ./packages/admin-core
COPY packages/openapi ./packages/openapi
COPY packages/vault-api ./packages/vault-api
COPY scripts ./scripts

RUN npm ci \
    && npm run generate --workspace @keyhort/vault-api \
    && npm run build --workspace @keyhort/vault-api \
    && npm run build --workspace @keyhort/admin-core \
    && npm run build --workspace @keyhort/vault

FROM node:22-alpine AS runtime

ENV NODE_ENV=production \
    KEYHORT_VAULT_LISTEN=:8080

WORKDIR /app

RUN mkdir /app/data && chown node:node /app/data

COPY --chown=node:node --from=build /app/apps/vault/package.json ./package.json
COPY --chown=node:node --from=build /app/apps/vault/dist ./dist
COPY --chown=node:node --from=build /app/packages/admin-core/package.json ./node_modules/@keyhort/admin-core/package.json
COPY --chown=node:node --from=build /app/packages/admin-core/dist ./node_modules/@keyhort/admin-core/dist
COPY --chown=node:node --from=build /app/packages/vault-api/package.json ./node_modules/@keyhort/vault-api/package.json
COPY --chown=node:node --from=build /app/packages/vault-api/dist ./node_modules/@keyhort/vault-api/dist
COPY --chown=node:node --from=build /app/node_modules/@noble ./node_modules/@noble

USER node

VOLUME ["/app/data"]
EXPOSE 8080

CMD ["node", "dist/main.js"]
