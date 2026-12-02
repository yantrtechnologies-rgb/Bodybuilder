# One container: the API plus the built web app. Runs unchanged on AWS App Runner, ECS/Fargate or any EC2 host.
#   docker build -t bodybuilder .
#   docker run -p 8080:8080 -e DATABASE_URL=... -e AUTH_SECRET=... -e ADMIN_PASSWORD=... bodybuilder
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://localhost:8080/api/health || exit 1
CMD ["node", "server/src/server.js"]
