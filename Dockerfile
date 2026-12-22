FROM node:22-slim
WORKDIR /app
COPY package.json server.js lib.js ./
COPY public ./public
ENV DATA_DIR=/data PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node","server.js"]
