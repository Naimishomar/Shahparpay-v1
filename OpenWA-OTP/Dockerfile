FROM node:20-alpine

WORKDIR /app

# Enable pnpm matching packageManager in package.json
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

EXPOSE 3000

CMD ["node", "src/index.js"]
