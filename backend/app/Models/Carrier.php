<?php

namespace App\Models;

use App\Domain\Entities\Carrier as CarrierEntity;
use App\Domain\Entities\Cnpj;
use Illuminate\Database\Eloquent\Model;

class Carrier extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'name',
        'legal_name',
        'name_key',
        'cnpj',
        'origin_city',
        'origin_uf',
        'contact_name',
        'contact_phone',
        'contact_email',
        'status',
    ];

    /**
     * Chave do nome e máscara do CNPJ calculadas em todo save, inclusive pelos
     * seeders: são elas que os índices do cadastro único comparam.
     */
    protected static function booted(): void
    {
        static::saving(function (Carrier $carrier) {
            $carrier->name_key = CarrierEntity::nameKey((string) $carrier->name);
            $carrier->cnpj = Cnpj::format((string) $carrier->cnpj);
        });
    }

    protected function casts(): array
    {
        return [
            'id' => 'string',
        ];
    }

    public function freightTables()
    {
        return $this->hasMany(FreightTable::class);
    }
}
