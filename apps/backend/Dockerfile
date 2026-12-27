FROM node:22-alpine AS build
WORKDIR /app
COPY package.json ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/frontend/package.json apps/frontend/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm install
COPY apps/backend apps/backend
COPY packages/shared packages/shared
RUN cd apps/backend && npx prisma generate && npm run build
WORKDIR /app/apps/backend
CMD ["npm","run","start:prod"]
