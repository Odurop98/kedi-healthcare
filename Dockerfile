# API image. Used by Railway, or anywhere that runs containers.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY frontend/data/ /app/frontend/data/
USER node
EXPOSE 4000
CMD ["npm", "run", "deploy:start"]
