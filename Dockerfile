FROM node:22-bookworm-slim

# 安裝 git 與 SSL 憑證（確保 npm 套件與 WhatsApp WebSocket 加密連線穩定）
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public

# 預設持久化目錄（對應 Railway Volume 掛載路徑 /data）
RUN mkdir -p /data

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

CMD ["node", "src/index.js"]
