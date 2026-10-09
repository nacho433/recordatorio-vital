# Build con contexto en la raíz del monorepo para incluir el workspace @rv/shared
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/gateway/package.json services/gateway/
RUN npm ci --workspace @rv/gateway --omit=dev
COPY packages/shared packages/shared
COPY services/gateway services/gateway
WORKDIR /app/services/gateway
EXPOSE 3000
CMD ["node", "src/index.js"]
