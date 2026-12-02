# ==========================================================
# Résidence Catalog — Web (Next.js, build standalone)
# ==========================================================

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

FROM deps AS build
# NEXT_PUBLIC_* sont inlinées au build côté client : l'URL publique de
# l'API (ex. https://api.residence-catalog.tg) doit être fournie ici.
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Mode étude de marché : inliné au build. Défaut = true.
ARG NEXT_PUBLIC_MARKET_STUDY_MODE=true
ENV NEXT_PUBLIC_MARKET_STUDY_MODE=$NEXT_PUBLIC_MARKET_STUDY_MODE
ARG NEXT_PUBLIC_SURVEY_FUNNEL_ENABLED=false
ENV NEXT_PUBLIC_SURVEY_FUNNEL_ENABLED=$NEXT_PUBLIC_SURVEY_FUNNEL_ENABLED
COPY apps/web/ apps/web/
RUN pnpm --filter web build

# COPY conserve les modes du contexte Linux, y compris ceux d'un checkout privé.
RUN find apps/web/public apps/web/.next/static -type d -exec chmod 0755 {} + \
  && find apps/web/public apps/web/.next/static -type f -exec chmod 0644 {} +

FROM node:22-alpine AS runner
RUN apk upgrade --no-cache libcrypto3 libssl3 zlib \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
            /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

WORKDIR /app
# Serveur standalone + dépendances minimales générés par Next.js
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build --chown=0:0 /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=0:0 /app/apps/web/public ./apps/web/public

USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
