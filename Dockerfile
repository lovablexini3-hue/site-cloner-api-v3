FROM node:20-bookworm

# Python para perfectclone y zip para empaquetar
RUN apt-get update && apt-get install -y zip python3 python3-venv && rm -rf /var/lib/apt/lists/*

# Entorno virtual con perfectclone y Chromium (Playwright)
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

WORKDIR /app
COPY perfectclone ./perfectclone
RUN pip install --no-cache-dir ./perfectclone \
 && playwright install --with-deps chromium

# API en Node
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
COPY public ./public

ENV DATA_DIR=/data
CMD ["node", "server.js"]
