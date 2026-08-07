# Optional: build the planner into a tiny static image served by nginx.
#
#   docker build -f docker/app/Dockerfile -t bg3-party-planner .
#
# Run it from docker/full-stack/docker-compose.yml to get the app and CouchDB
# on one network, with nginx proxying /db → couchdb (so there is no CORS setup
# and no credentials in the client bundle).

# ---- build ----------------------------------------------------------------
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY . .
# /db is proxied by nginx at runtime, so the bundle needs no absolute URL.
ENV VITE_COUCH_URL=/db
ENV VITE_DEFAULT_STORAGE=couch
RUN npm run build

# ---- serve ----------------------------------------------------------------
FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY docker/app/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
