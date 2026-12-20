# Obraz dla Hugging Face Spaces (Docker) — Node + Chromium z Playwright
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .

ENV NODE_ENV=production \
    PORT=7860 \
    HOST=0.0.0.0 \
    DATA_DIR=/tmp/iphone-okazje
EXPOSE 7860
USER 1000
CMD ["node", "server.js"]
