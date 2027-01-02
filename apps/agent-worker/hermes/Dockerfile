FROM docker.io/library/node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

ENV HERMES_VERSION=v1.1.3
ENV HERMES_HOME=/workspace/hermes

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates \
      git \
      python3 \
      ripgrep \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f /uv /usr/local/bin/uv

RUN git clone --depth 1 --branch "${HERMES_VERSION}" https://github.com/NousResearch/hermes-agent.git /opt/hermes-agent \
    && UV_PYTHON_INSTALL_DIR=/opt/uv-python uv venv --python 3.14 /opt/hermes-venv \
    && uv pip install --no-cache --compile-bytecode --python /opt/hermes-venv/bin/python -e /opt/hermes-agent \
    && (/opt/hermes-venv/bin/python -m compileall -q /opt/hermes-agent || true) \
    && ln -sf /opt/hermes-venv/bin/hermes /usr/local/bin/hermes \
    && hermes --help > /dev/null

RUN mkdir -p "${HERMES_HOME}" \
    && hermes config set model.provider custom > /dev/null \
    && hermes config set model.default '' > /dev/null \
    && hermes config set model.base_url http://polychat.harness.internal > /dev/null \
    && hermes config set model.api_key polychat-gateway > /dev/null \
    && hermes config set model.context_length 128000 > /dev/null

WORKDIR /opt/daemon

RUN printf '{"private":true,"type":"module"}' > package.json \
    && npm install --omit=peer agents@0.38.1 zod@4.6.7 \
    && npm cache clean --force

COPY daemon.ts start-hermes.sh /opt/daemon/

RUN chmod 0755 /opt/daemon/start-hermes.sh

WORKDIR /workspace

ENTRYPOINT ["node", "/opt/daemon/daemon.ts"]
