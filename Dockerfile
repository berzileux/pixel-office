# Static site on nginx, non-root, listening on 8080 for Cloud Run
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY deploy/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/snippets/security-headers.conf

COPY --chown=nginx:nginx index.html agents.json favicon.svg /usr/share/nginx/html/
COPY --chown=nginx:nginx 2d/ /usr/share/nginx/html/2d/
COPY --chown=nginx:nginx js/ /usr/share/nginx/html/js/
COPY --chown=nginx:nginx vendor/ /usr/share/nginx/html/vendor/
COPY --chown=nginx:nginx assets/ /usr/share/nginx/html/assets/

EXPOSE 8080
