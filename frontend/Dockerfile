# syntax=docker/dockerfile:1
# Production image for the doctr8 frontend (TanStack Start). Builds with the
# full toolchain, serves the build with `vite preview`: this project's own
# README names that as how to serve a production build, and (confirmed by
# reading Vite's preview server source) it reuses vite.config.ts's
# `server.proxy`, so /api/* and the WebSocket both still reach the backend
# named by DOCTR8_API_URL with no extra reverse proxy needed.
#
# The runtime stage copies the whole build directory, not just dist/: the
# TanStack Start Vite plugin resolves its route entry from the source tree
# at config-load time even under `vite preview`, so `src/` (and the rest of
# the project, not just the built output) has to be present too. Confirmed
# by actually running the built image — a dist-only runtime stage fails at
# startup with "Could not resolve entry for router entry: router in /app/src".

### Build ###
FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

### Runtime ###
FROM node:22-slim AS runtime
WORKDIR /app
RUN useradd --system --no-create-home --uid 10001 doctr8

# --chown, not a later `chown -R`: vite preview writes a bundled copy of
# vite.config.ts into node_modules/.vite-temp/ on every start, so the
# non-root user needs write access there, not just read access to the tree.
COPY --from=builder --chown=doctr8:doctr8 /app ./

USER doctr8
ENV PORT=4173
EXPOSE 4173
CMD ["sh", "-c", "npx vite preview --host 0.0.0.0 --port ${PORT} --strictPort"]
