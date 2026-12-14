FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY server.mjs ./
RUN mkdir -p data && chmod -R 777 data
ENV PORT=7860
EXPOSE 7860
CMD ["node", "server.mjs"]
