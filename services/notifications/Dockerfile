# Build con contexto en la raíz del monorepo para incluir el workspace @rv/shared
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/notifications/package.json services/notifications/
RUN npm ci --workspace @rv/notifications --omit=dev
COPY packages/shared packages/shared
COPY services/notifications services/notifications
WORKDIR /app/services/notifications
EXPOSE 3003
CMD ["node", "src/index.js"]
