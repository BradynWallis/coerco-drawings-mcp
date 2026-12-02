# Coerco Drawings MCP server - Azure Container Apps (Australia East)
# Serves Streamable HTTP MCP on :8000 at /mcp. HTTPS and OAuth are handled by the Container Apps host.
FROM node:22-bookworm-slim

# poppler-utils: pdftoppm for the drawing / GA preview images
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=8000 \
    TZ=Australia/Perth

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY engine ./engine

USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
