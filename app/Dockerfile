FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --chown=node:node server.js dashboard.js ./
COPY --chown=node:node portal-server.js ./
COPY --chown=node:node portal ./portal
COPY --chown=node:node portal-public ./portal-public
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node public ./public
USER node
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
EXPOSE 3000
CMD ["node", "portal-server.js"]
