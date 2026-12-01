<?php

namespace Tests\Feature;

use App\Models\User;

/**
 * Gestão de usuários: antes, qualquer usuário comum criava, excluía e
 * promovia a si mesmo a Admin.
 */
class UserPermissionsTest extends ApiTestCase
{
    private array $operator;

    protected function setUp(): void
    {
        parent::setUp();
        $this->operator = $this->createTenantUser('operador@interlinked.io');
    }

    private function id(string $email): string
    {
        return User::where('email', $email)->value('id');
    }

    public function test_regular_user_cannot_promote_itself(): void
    {
        $this->patchJson('/api/v1/users/'.$this->id('operador@interlinked.io'), ['role' => 'Admin'], $this->authHeaders($this->operator['token']))
            ->assertForbidden();

        $this->assertSame('Usuário', User::where('email', 'operador@interlinked.io')->value('role'));
    }

    public function test_regular_user_cannot_touch_other_users(): void
    {
        $admin = $this->id('admin@interlinked.io');
        $headers = $this->authHeaders($this->operator['token']);

        $this->patchJson("/api/v1/users/{$admin}", ['name' => 'Renomeado por outro'], $headers)->assertForbidden();
        $this->patchJson("/api/v1/users/{$admin}", ['status' => 'Inativo'], $headers)->assertForbidden();
        $this->deleteJson("/api/v1/users/{$admin}", [], $headers)->assertForbidden();
        $this->postJson('/api/v1/users', [
            'name' => 'Intruso', 'email' => 'intruso@x.com', 'password' => 'segredo1', 'role' => 'Admin',
        ], $headers)->assertForbidden();

        $this->assertNotSame('Renomeado por outro', User::where('email', 'admin@interlinked.io')->value('name'));
        $this->assertSame(0, User::where('email', 'intruso@x.com')->count());
    }

    public function test_regular_user_updates_own_name(): void
    {
        $this->patchJson('/api/v1/users/'.$this->id('operador@interlinked.io'), [
            'name' => 'Operador Renomeado',
        ], $this->authHeaders($this->operator['token']))->assertOk();

        $this->assertSame('Operador Renomeado', User::where('email', 'operador@interlinked.io')->value('name'));
    }

    public function test_admin_cannot_lock_itself_out(): void
    {
        $admin = $this->id('admin@interlinked.io');

        $this->patchJson("/api/v1/users/{$admin}", ['role' => 'Usuário'], $this->authHeaders())->assertStatus(422);
        $this->patchJson("/api/v1/users/{$admin}", ['status' => 'Inativo'], $this->authHeaders())->assertStatus(422);
        // Reenviar os valores atuais (formulário completo) não é alteração.
        $this->patchJson("/api/v1/users/{$admin}", ['role' => 'Admin', 'name' => 'Admin Master'], $this->authHeaders())->assertOk();
    }

    public function test_admin_manages_other_users(): void
    {
        $operator = $this->id('operador@interlinked.io');

        $this->patchJson("/api/v1/users/{$operator}", ['role' => 'Admin'], $this->authHeaders())->assertOk();
        $this->deleteJson("/api/v1/users/{$operator}", [], $this->authHeaders())->assertOk();
    }
}
