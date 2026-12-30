# syntax=docker/dockerfile:1
# Production image for the doctr8 API. Multi-stage: compiles with the full
# Rust toolchain, ships only the binary on a minimal runtime base.

### Build ###
FROM rust:1-slim-bookworm AS builder
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends pkg-config \
    && rm -rf /var/lib/apt/lists/*

# Cache dependency compilation in its own layer, invalidated only when
# Cargo.toml/Cargo.lock change (not on every source edit).
COPY Cargo.toml Cargo.lock ./
RUN mkdir src \
    && echo "fn main() {}" > src/main.rs \
    && cargo build --release --locked \
    && rm -rf src

COPY . .
# The offline query cache (.sqlx/) covers the two compile-time-checked
# queries in the codebase; this lets the image build without a live
# database, matching CI (.github/workflows/ci.yml).
ENV SQLX_OFFLINE=true
RUN touch src/main.rs build.rs \
    && cargo build --release --locked

### Runtime ###
FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 doctr8 \
    && useradd --system --no-create-home --uid 10001 --gid doctr8 doctr8

COPY --from=builder /app/target/release/doctr8-api /usr/local/bin/doctr8-api

USER doctr8
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/doctr8-api"]
