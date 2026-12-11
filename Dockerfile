FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY web ./web
ENV PORT=8080 DATA_DIR=/app/data NODE_ENV=production
RUN mkdir -p /app/data && chown -R node:node /app/data
EXPOSE 8080
VOLUME ["/app/data"]
USER node
CMD ["node", "server/index.js"]
