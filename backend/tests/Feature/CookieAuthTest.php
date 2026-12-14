<?php

namespace Tests\Feature;

use Symfony\Component\HttpFoundation\Cookie;

class CookieAuthTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->withCredentials();
    }

    /** @return array{auth: Cookie, csrf: Cookie} */
    private function loginCookies(): array
    {
        $response = $this->postJson('/api/v1/login', [
            'email' => 'admin@interlinked.io',
            'password' => 'admin123',
        ])->assertOk();

        $auth = $response->getCookie('auth_token', false);
        $csrf = $response->getCookie('csrf_token', false);

        $this->assertNotNull($auth);
        $this->assertNotNull($csrf);
        $this->assertTrue($auth->isHttpOnly());
        $this->assertFalse($csrf->isHttpOnly());
        $this->assertSame('lax', $auth->getSameSite());

        return ['auth' => $auth, 'csrf' => $csrf];
    }

    public function test_login_cookies_authenticate_me_without_bearer(): void
    {
        $cookies = $this->loginCookies();

        $this->withUnencryptedCookie('auth_token', $cookies['auth']->getValue())
            ->getJson('/api/v1/me')
            ->assertOk()
            ->assertJsonPath('email', 'admin@interlinked.io');
    }

    public function test_cookie_mutation_requires_csrf_header(): void
    {
        $cookies = $this->loginCookies();

        $this->withUnencryptedCookie('auth_token', $cookies['auth']->getValue())
            ->putJson('/api/v1/company/settings', ['quotation_validity_days' => 5])
            ->assertStatus(419);

        $this->withUnencryptedCookie('auth_token', $cookies['auth']->getValue())
            ->withUnencryptedCookie('csrf_token', $cookies['csrf']->getValue())
            ->withHeader('X-CSRF-Token', $cookies['csrf']->getValue())
            ->putJson('/api/v1/company/settings', ['quotation_validity_days' => 5])
            ->assertOk()
            ->assertJsonPath('data.quotation_validity_days', 5);
    }

    public function test_logout_clears_cookies(): void
    {
        $cookies = $this->loginCookies();

        $response = $this->withUnencryptedCookie('auth_token', $cookies['auth']->getValue())
            ->withUnencryptedCookie('csrf_token', $cookies['csrf']->getValue())
            ->withHeader('X-CSRF-Token', $cookies['csrf']->getValue())
            ->postJson('/api/v1/logout')
            ->assertOk();

        $response->assertCookieExpired('auth_token');
        $response->assertCookieExpired('csrf_token');
    }
}
