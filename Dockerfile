# Production image cho API và Worker (cùng code, khác CMD)
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build:prod

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
# --ignore-scripts: bỏ qua husky/prisma postinstall (devDependency không có trong image runtime)
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Prisma client đã generate ở stage build (engine + generated client)
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/dist ./dist
COPY prisma ./prisma

USER node
EXPOSE 3000
# Override CMD thành ["node", "dist/entrypoints/worker.js"] cho worker
CMD ["node", "dist/entrypoints/server.js"]
