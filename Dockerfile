FROM nginx:alpine-slim

# Remove default nginx welcome config and copy minimal PWA config + static files
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY app/ /usr/share/nginx/html/

EXPOSE 83
