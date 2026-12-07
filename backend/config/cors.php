<?php

// CORS restrito: o frontend fala com a API pelo mesmo domínio (proxy do
// server.mjs), então nenhuma origem cruzada é necessária. O APP_URL é a
// origem pública; CORS_ALLOWED_ORIGINS permite uma lista extra separada por
// vírgula (ex.: um painel em outro domínio). Sem APP_URL, o default é o
// endereço local do compose.
$origins = trim((string) env('CORS_ALLOWED_ORIGINS', ''));

if ($origins === '') {
    $origins = (string) env('APP_URL', 'http://localhost:3000');
}

$allowedOrigins = array_values(array_filter(array_map(
    static fn (string $origin): string => rtrim(trim($origin), '/'),
    explode(',', $origins)
)));

return [
    'paths' => ['api/*'],
    'allowed_methods' => ['*'],
    'allowed_origins' => $allowedOrigins,
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['*'],
    'exposed_headers' => [],
    'max_age' => 0,
    'supports_credentials' => false,
];
