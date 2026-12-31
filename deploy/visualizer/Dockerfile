FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# tsx is a dev dependency of the site and is needed to run the worker.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate \
    && pnpm install --frozen-lockfile --ignore-scripts --prod=false

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates chromium ffmpeg fontconfig fonts-dejavu-core fonts-liberation2 fonts-noto-color-emoji util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && ffmpeg -version && ffprobe -version && chromium --version && flock --version \
    && printf '%s\n' '<fontconfig>' \
       '<alias binding="strong"><family>Georgia</family><prefer><family>Liberation Serif</family></prefer></alias>' \
       '</fontconfig>' > /etc/fonts/conf.d/30-visualizer.conf \
    && fc-match Arial | grep -i sans \
    && fc-match "Courier New" | grep -i mono \
    && fc-match Georgia | grep -i serif \
    && fc-match monospace | grep -i mono

WORKDIR /app
ENV NODE_ENV=production \
    HOME=/tmp \
    VISUALIZER_CHROME=/usr/bin/chromium \
    VISUALIZER_JOB_ROOT=/var/lib/parallax/visualizer
COPY --from=dependencies /app/node_modules/ ./node_modules/
COPY package.json tsconfig.json ./
COPY lib/visualizer-jobs.ts ./lib/
COPY lib/public-tools/fft.ts lib/public-tools/visualizer-audio.ts lib/public-tools/visualizer-render.ts ./lib/public-tools/
COPY lib/public-tools/studio/ ./lib/public-tools/studio/
COPY public/visualizer/fonts/ ./public/visualizer/fonts/
COPY scripts/visualizer/ ./scripts/visualizer/
USER node
CMD ["flock", "--nonblock", "--no-fork", "/var/lib/parallax/visualizer/.worker.lock", "node", "--import", "tsx", "scripts/visualizer/worker.ts"]
