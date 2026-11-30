# Static site served by Caddy. js/config.js is written at container start from environment
# variables (scripts/write-config.mjs), so one image serves any environment.
FROM caddy:2.10.2-alpine AS caddy

FROM node:22.21.1-alpine3.22
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy

WORKDIR /app
COPY Caddyfile scripts/write-config.mjs scripts/start.sh ./
COPY *.html /srv/
COPY css /srv/css
COPY img /srv/img
COPY js /srv/js
COPY vendor /srv/vendor

# Only js/ is writable, and only so config.js can be written at start.
RUN chmod +x /app/start.sh && rm -f /srv/js/config.js && chown node:node /srv/js
USER node
ENV XDG_CONFIG_HOME=/tmp XDG_DATA_HOME=/tmp

CMD ["/app/start.sh"]
