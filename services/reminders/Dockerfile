# Build con contexto en la raíz del monorepo para incluir el workspace @rv/shared
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/reminders/package.json services/reminders/
RUN npm ci --workspace @rv/reminders --omit=dev
COPY packages/shared packages/shared
COPY services/reminders services/reminders
WORKDIR /app/services/reminders
EXPOSE 3002
CMD ["node", "src/index.js"]
