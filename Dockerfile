# Stage 1: build the React + Vite + TypeScript frontend (reproducible: uses the lockfile)
FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# No .env is required: nothing in the build reads a secret.
RUN npm run build

# Stage 2: FastAPI + Zero-Key PP-OCRv4 (RapidOCR ONNX) serving both /api/* and React dist/ on port 3000
FROM python:3.11-slim AS runner
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 libgomp1 libgl1 curl \
  && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/vision_server.py ./backend/vision_server.py
COPY --from=builder /app/dist ./dist
RUN useradd -m -u 10001 appuser && chown -R appuser:appuser /app
USER appuser
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=25s --retries=5 \
  CMD curl -sf http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["uvicorn", "backend.vision_server:app", "--host", "0.0.0.0", "--port", "3000"]
