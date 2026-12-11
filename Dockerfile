FROM node:22-alpine
# ffmpeg + yt-dlp (with yt-dlp-ejs; Node is the JS runtime) for YouTube audio on the Sonos
RUN apk add --no-cache ffmpeg python3 \
 && python3 -m venv /opt/yt \
 && /opt/yt/bin/pip install --no-cache-dir -U "yt-dlp[default]" \
 && chown -R node:node /opt/yt
ENV YTDLP=/opt/yt/bin/yt-dlp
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
