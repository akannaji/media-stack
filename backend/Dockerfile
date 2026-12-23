# Multi-stage Node 24 LTS build with matching musl libc across stages for native better-sqlite3
FROM node:24-alpine AS builder
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
RUN mkdir -p /data
EXPOSE 3001
CMD ["node", "src/index.js"]
