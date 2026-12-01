# Base fixada por digest (Alpine 3.24.1): a tag é móvel — sem o digest,
# o pin de pacote abaixo quebraria quando o repositório Alpine substituir
# a versão. Atualizar o digest é ato deliberado.
FROM php:8.4-fpm-alpine@sha256:49734670eccf414af884c2a0c2e558401e228615f8028f1c9fca30a0d4fb1bc2 AS base

SHELL ["/bin/ash", "-o", "pipefail", "-c"]

# libpng + gd: o dompdf exige GD para embutir imagem (o logo no PDF de coleta).
# libpq-dev + pdo_pgsql: o banco da aplicacao e o PostgreSQL. O pdo_mysql fica
# so para o comando que importa os dados de uma instalacao antiga em MySQL
# (php artisan db:import-mysql). pcntl: sem ele o worker nao aplica o timeout
# dos jobs (AnswerChatMessageJob declara 180s).
RUN apk add --no-cache nginx=1.30.8-r0 sqlite-dev=3.53.4-r0 curl=8.21.0-r0 libpng-dev=1.6.59-r0 libpq-dev=18.7-r0 \
    && docker-php-ext-install pdo pdo_sqlite pdo_mysql pdo_pgsql gd pcntl

WORKDIR /app

COPY nginx.conf /etc/nginx/http.d/default.conf

RUN printf "[global]\nerror_log = /proc/self/fd/2\n" > /usr/local/etc/php-fpm.d/zz-dockerlog.conf

COPY . .

RUN curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer \
    && composer config --global policy.advisories.block false \
    && composer install --no-dev --no-interaction --optimize-autoloader

RUN mkdir -p storage/framework/views storage/framework/cache/data storage/framework/sessions storage/app/public storage/logs bootstrap/cache database \
    && chown -R www-data:www-data storage bootstrap/cache database

RUN chmod +x docker-entrypoint.sh

EXPOSE 8000

CMD ["sh", "docker-entrypoint.sh"]

FROM base AS dev

RUN composer install --no-interaction --optimize-autoloader