# ── Stage 1: heavy system deps (Python, LLVM) ──────────────────────────────
# This layer is cached. It only reruns when the apt/pip installs change.
FROM node:26.15.1-trixie AS base
WORKDIR /app
RUN apt-get update && apt-get install -y \
    clang \
    lld \
    llvm \
    llvm-dev \
    build-essential \
    python3 \
    python3-pip \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*
COPY python/requirements.txt ./python/requirements.txt
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip install --no-cache-dir --upgrade pip==26.2.2 \
    && pip install --no-cache-dir -r python/requirements.txt
RUN npm install --global npm@12.2.1

# ── Stage 2: npm install (all deps, for dev + build) ───────────────────────
FROM base AS deps
COPY package*.json .npmrc ./
COPY tools/eslint-config/package.json ./tools/eslint-config/package.json
RUN npm ci

# ── Stage 3: development ────────────────────────────────────────────────────
FROM deps AS development
COPY . .
EXPOSE 5174 3000
CMD ["sh", "-c", "npm run dev -- --host 0.0.0.0 & npm run dev-server"]

# ── Stage 4: build the frontend + backend ──────────────────────────────────
FROM deps AS builder
COPY . .
RUN npm run build && npm run build-server
RUN python3 python/verify_runtime.py

# ── Stage 5: production runtime ────────────────────────────────────────────
# Inherits system deps from base (Python/LLVM needed at runtime).
# Installs only production npm deps — no dev bloat.
FROM base AS production
ENV NODE_ENV=production PORT=3000
COPY package*.json .npmrc ./
COPY tools/eslint-config/package.json ./tools/eslint-config/package.json
RUN npm ci --omit=dev
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/backend_dist ./backend_dist
COPY --from=builder --chown=node:node /app/python ./python
USER node
EXPOSE 3000
CMD ["node", "backend_dist/server.js"]
