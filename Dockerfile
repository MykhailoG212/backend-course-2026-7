FROM node:20
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
# Створюємо директорію кешу
RUN mkdir -p /app/cache
EXPOSE 3000 9229
CMD ["npm", "run", "dev"]