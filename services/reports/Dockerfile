# Build con contexto en la raíz del monorepo para incluir el workspace @rv/shared
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/reports/package.json services/reports/
RUN npm ci --workspace @rv/reports --omit=dev
COPY packages/shared packages/shared
COPY services/reports services/reports
WORKDIR /app/services/reports
EXPOSE 3005
CMD ["node", "src/index.js"]
