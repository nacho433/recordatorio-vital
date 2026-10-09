# Build con contexto en la raíz del monorepo para incluir el workspace @rv/shared
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/voice/package.json services/voice/
RUN npm ci --workspace @rv/voice --omit=dev
COPY packages/shared packages/shared
COPY services/voice services/voice
WORKDIR /app/services/voice
EXPOSE 3004
CMD ["node", "src/index.js"]
