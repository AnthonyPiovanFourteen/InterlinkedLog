<?php

namespace App\Http\Middleware;

use App\Domain\Services\AuthService;
use App\Domain\Services\TenantContext;
use Closure;
use Illuminate\Http\Request;

class TokenAuthMiddleware
{
    public function __construct(
        private AuthService $authService,
        private TenantContext $tenantContext,
    ) {}

    public function handle(Request $request, Closure $next)
    {
        $bearer = $request->bearerToken();
        $token = $bearer ?: (string) $request->cookie('auth_token');

        if (! $token) {
            return response()->json(['message' => 'Token não informado'], 401);
        }

        // Cookie é autenticação de navegador: exige o token CSRF de
        // duplo envio. Clientes com Bearer continuam isentos.
        if ($bearer === null && ! $this->csrfValid($request)) {
            return response()->json(['message' => 'CSRF token inválido'], 419);
        }

        $user = $this->authService->validateToken($token);

        if (! $user) {
            return response()->json(['message' => 'Token inválido ou expirado'], 401);
        }

        $request->attributes->set('auth_user', $user);
        $request->attributes->set('user_id', $user['id']);
        $request->attributes->set('company_id', $user['company_id']);
        // O escopo de tenant passa a ler daqui, não do binding de request:
        // assim vale também em worker de fila e em comando artisan.
        $this->tenantContext->setCompanyId($user['company_id']);
        $request->attributes->set('user_role', $user['role']);

        return $next($request);
    }

    private function csrfValid(Request $request): bool
    {
        if (in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'], true)) {
            return true;
        }

        $cookie = (string) $request->cookie('csrf_token');
        $header = (string) $request->header('X-CSRF-Token');

        return $cookie !== '' && $header !== '' && hash_equals($cookie, $header);
    }
}
