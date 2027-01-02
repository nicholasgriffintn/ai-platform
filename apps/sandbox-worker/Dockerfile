FROM docker.io/cloudflare/sandbox:1.0.3@sha256:fc1740c3cba26461f0ab1771287c84018ab2cca43a70ebb823087c85d780aaec AS sandbox

FROM docker.io/library/node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential ca-certificates coreutils curl git inotify-tools jq procps \
    python3 python3-pip python3-venv unzip wget \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g corepack@0.37.0 \
  && npm cache clean --force \
  && corepack enable

COPY --from=sandbox /usr/local/bin/sandbox-shim /usr/local/bin/sandbox-shim
COPY --from=ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f /uv /uvx /usr/local/bin/

ENV NODE_EXTRA_CA_CERTS=/etc/cloudflare/certs/cloudflare-containers-ca.crt
ENV REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt

WORKDIR /workspace

CMD ["sleep", "infinity"]
