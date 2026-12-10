FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# Install dependencies first so Docker can cache this layer.
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
RUN npm ci --omit=dev

# Copy the rest of the app.
COPY . .

EXPOSE 4000
CMD ["npm", "start"]
