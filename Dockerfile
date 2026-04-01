FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3000
ENV NODE_ENV=production
ENV PLECTO_ORCHESTRATOR_URL=http://orchestrator:19080
ENV PLECTO_GATEWAY_URL=http://gateway:19081
CMD ["npm", "start"]
