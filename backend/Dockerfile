FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# 切换国内阿里云 Debian 与 PyPI 镜像源，确保本地及阿里云大陆服务器构建免代理极速完成
RUN sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null || true && \
    apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libpangoft2-1.0-0 \
    libcairo2 \
    libgdk-pixbuf-2.0-0 \
    libffi-dev \
    shared-mime-info \
    fonts-noto-cjk \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml /app/pyproject.toml
RUN mkdir -p /app/src/ai_observer && \
    printf '"""占位包初始化，用于缓存第三方依赖层。"""\n' > /app/src/ai_observer/__init__.py && \
    pip install -i https://mirrors.aliyun.com/pypi/simple/ --upgrade pip setuptools && \
    pip install -i https://mirrors.aliyun.com/pypi/simple/ .

COPY src /app/src
RUN pip install --no-deps --no-build-isolation .

RUN mkdir -p /app/data/pdfs

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8787/api/health || exit 1

CMD ["ai-observer", "serve"]
