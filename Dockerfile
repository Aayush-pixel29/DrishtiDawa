# Stage 1: build the React + Vite + TypeScript frontend (reproducible: uses the lockfile)
FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# No .env is required: nothing in the build reads a secret.
RUN npm run build

# Stage 2: tiny static server on port 3000
FROM node:20-alpine AS runner
WORKDIR /app
RUN npm install -g serve@14.2.4 --no-audit --no-fund
COPY --from=builder /app/dist ./dist
ENV NODE_ENV=production
EXPOSE 3000
USER node
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null 2>&1 || exit 1
CMD ["serve", "-s", "dist", "-l", "3000"]
