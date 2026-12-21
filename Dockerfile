# Railway builds this on every push to main. Layers are cached, so a code-only
# change rebuilds just the last steps.
FROM node:24-bookworm-slim
RUN apt-get -o Acquire::Retries=2 update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ffmpeg ca-certificates postgresql-client \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY scripts ./scripts
COPY src ./src
ENV NODE_ENV=production
CMD ["node","src/index.ts"]
