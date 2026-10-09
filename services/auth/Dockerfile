# Build con contexto en la raíz del monorepo para incluir el workspace @rv/shared
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/auth/package.json services/auth/
RUN npm ci --workspace @rv/auth --omit=dev
COPY packages/shared packages/shared
COPY services/auth services/auth
WORKDIR /app/services/auth
EXPOSE 3001
CMD ["node", "src/index.js"]
