<?php

namespace App\Domain\Entities;

/**
 * Canais de notificação ligados por tipo, por empresa. O sino e o e-mail são
 * independentes: desligar o sino não impede o e-mail e vice-versa.
 */
class NotificationPreferences
{
    /** Tipo da notificação => prefixo das colunas. */
    public const TYPES = [
        AppNotification::TYPE_TRACKING => 'tracking',
        AppNotification::TYPE_DELIVERY => 'delivery',
        AppNotification::TYPE_DELAY => 'delay',
        AppNotification::TYPE_POD => 'pod',
    ];

    /**
     * @param  array<string, bool>  $inApp
     * @param  array<string, bool>  $email
     */
    public function __construct(
        public readonly string $companyId,
        private array $inApp,
        private array $email,
    ) {}

    public static function defaults(string $companyId): self
    {
        $email = array_fill_keys(array_keys(self::TYPES), true);
        // Rastreio por e-mail é ruído por padrão; entrega, atraso e POD são
        // exceções que o operador quer ver fora do sistema.
        $email[AppNotification::TYPE_TRACKING] = false;

        return new self(
            $companyId,
            array_fill_keys(array_keys(self::TYPES), true),
            $email,
        );
    }

    public function inAppEnabled(string $type): bool
    {
        // O sino é o histórico da empresa e não pode ser desligado por tipo.
        return true;
    }

    public function emailEnabled(string $type): bool
    {
        return $this->email[$type] ?? true;
    }

    /** @return array<string, array{in_app: bool, email: bool}> */
    public function toArray(): array
    {
        $result = [];
        foreach (array_keys(self::TYPES) as $type) {
            $result[$type] = [
                'in_app' => true,
                'email' => $this->emailEnabled($type),
            ];
        }

        return $result;
    }

    public function with(string $type, bool $inApp, bool $email): self
    {
        $inAppMap = $this->inApp;
        $emailMap = $this->email;
        $inAppMap[$type] = $inApp;
        $emailMap[$type] = $email;

        return new self($this->companyId, $inAppMap, $emailMap);
    }
}
