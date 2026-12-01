<?php

use App\Console\Commands\CreateAdminCommand;
use App\Console\Commands\ImportMysqlCommand;
use App\Console\Commands\SeedCommand;
use App\Console\Commands\SyncTrackingCommand;
use App\Http\Middleware\ForceJsonResponse;
use App\Http\Middleware\TenantMiddleware;
use App\Http\Middleware\TokenAuthMiddleware;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withCommands([
        SeedCommand::class,
        CreateAdminCommand::class,
        SyncTrackingCommand::class,
        ImportMysqlCommand::class,
    ])
    ->withMiddleware(function (Middleware $middleware) {
        $middleware->alias([
            'auth.token' => TokenAuthMiddleware::class,
            'tenant' => TenantMiddleware::class,
        ]);
        $middleware->prepend(ForceJsonResponse::class);
        // Único proxy confiado: o container do frontend (IP fixo na rede
        // docker, ver docker-compose.yml). O nginx->php-fpm via FastCGI não
        // injeta X-Forwarded-For; confiar em qualquer outra origem permitiria
        // forjar o IP e escapar do rate limiting.
        $middleware->trustProxies(at: ['172.28.0.10']);
    })
    ->withExceptions(function (Exceptions $exceptions) {
        $exceptions->render(function (AuthenticationException $e, $request) {
            return response()->json(['message' => 'Não autenticado'], 401);
        });
        // Rede de segurança para o mesmo caso fora da URL (filtro na query
        // string, por exemplo): uuid malformado é registro que não existe.
        // Os parâmetros de rota já são barrados antes (AppServiceProvider).
        $exceptions->render(function (QueryException $e, $request) {
            if ($e->getCode() === '22P02' && str_contains($e->getMessage(), 'uuid')) {
                return response()->json(['message' => 'Registro não encontrado'], 404);
            }
        });
    })->create();
