<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\Carrier as CarrierEntity;
use App\Domain\Entities\CarrierStatus;
use App\Domain\Entities\Cnpj;
use App\Domain\Exceptions\CarrierAlreadyRegisteredException;
use App\Domain\Exceptions\CarrierInUseException;
use App\Domain\Repositories\CarrierRepository;
use App\Infrastructure\Persistence\TextMatch;
use App\Models\Carrier;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EloquentCarrierRepository implements CarrierRepository
{
    public function findById(string $id): ?CarrierEntity
    {
        $model = Carrier::find($id);
        if (! $model) {
            return null;
        }

        return $this->toEntity($model);
    }

    public function findAll(): array
    {
        // Ordem alfabética sem acento e sem caixa ("Ágil" antes de "Zeta"); a
        // collation C do banco ordenaria pelos bytes.
        $query = DB::getDriverName() === 'pgsql'
            ? Carrier::orderByRaw('lower(immutable_unaccent(name))')
            : Carrier::orderBy('name');

        return $query->get()
            ->map(fn ($m) => $this->toEntity($m))
            ->all();
    }

    public function findByOrigin(string $city, string $state): array
    {
        $query = Carrier::where('status', CarrierStatus::ATIVA)
            ->where('origin_uf', $state);
        TextMatch::equals($query, 'origin_city', $city);

        return $query->get()
            ->map(fn ($m) => $this->toEntity($m))
            ->all();
    }

    public function findByCnpjRoot(string $cnpj, ?string $exceptId = null): ?CarrierEntity
    {
        $value = Cnpj::normalize($cnpj);
        if (strlen($value) !== 14) {
            return null;
        }

        // A máscara é canônica (o model formata ao salvar): os 10 primeiros
        // caracteres de "XX.XXX.XXX/XXXX-DV" são a raiz — mesma expressão do
        // índice carriers_cnpj_root_unique.
        $model = Carrier::where('cnpj', 'like', substr(Cnpj::format($value), 0, 10).'%')
            ->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))
            ->first();

        return $model ? $this->toEntity($model) : null;
    }

    public function findDuplicate(string $name, string $cnpj, ?string $exceptId = null, string $legalName = ''): ?CarrierEntity
    {
        $sameRoot = $this->findByCnpjRoot($cnpj, $exceptId);
        if ($sameRoot) {
            return $sameRoot;
        }

        $incomplete = $this->findIncompleteMatch($name, $legalName, $exceptId);
        if ($incomplete) {
            return $incomplete;
        }

        $sameNameWithoutCnpj = Carrier::where('name_key', CarrierEntity::nameKey($name))
            ->where('cnpj', '')
            ->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))
            ->first();

        return $sameNameWithoutCnpj ? $this->toEntity($sameNameWithoutCnpj) : null;
    }

    public function findIncompleteMatch(string $name, string $legalName = '', ?string $exceptId = null): ?CarrierEntity
    {
        // Cadastros sem CNPJ são poucos (o catálogo de integráveis): filtrar
        // em PHP evita reproduzir a regra de nome em SQL.
        $model = Carrier::where('cnpj', '')
            ->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))
            ->get()
            ->first(fn (Carrier $c) => CarrierEntity::nameIsPartOf($c->name, $name)
                || ($legalName !== '' && CarrierEntity::nameIsPartOf($c->name, $legalName)));

        return $model ? $this->toEntity($model) : null;
    }

    public function claimCnpj(string $id, string $cnpj): bool
    {
        return Carrier::whereKey($id)->where('cnpj', '')->update([
            'cnpj' => Cnpj::format($cnpj),
            'updated_at' => now(),
        ]) === 1;
    }

    public function usageByOtherCompanies(string $id, string $companyId): int
    {
        return DB::table('freight_tables')->where('carrier_id', $id)->where('company_id', '!=', $companyId)->count()
            + DB::table('contracts')->where('carrier_id', $id)->where('company_id', '!=', $companyId)->count()
            + DB::table('carrier_credentials')->where('carrier_id', $id)->where('company_id', '!=', $companyId)->count()
            + DB::table('quotation_results')
                ->join('quotations', 'quotations.id', '=', 'quotation_results.quotation_id')
                ->where('quotation_results.carrier_id', $id)
                ->where('quotations.company_id', '!=', $companyId)
                ->count();
    }

    public function usage(string $id): array
    {
        // Query builder, não os models: FreightTable, Contract e
        // CarrierCredential têm escopo de tenant e contariam só a empresa
        // corrente.
        return [
            'freight_tables' => DB::table('freight_tables')->where('carrier_id', $id)->count(),
            'quotation_results' => DB::table('quotation_results')->where('carrier_id', $id)->count(),
            'contracts' => DB::table('contracts')->where('carrier_id', $id)->count(),
            'credentials' => DB::table('carrier_credentials')->where('carrier_id', $id)->count(),
        ];
    }

    public function save(CarrierEntity $carrier): void
    {
        $id = $carrier->id ?? Str::orderedUuid()->toString();
        // Duas requisições com a mesma transportadora passam juntas pela
        // checagem de duplicidade; os índices do cadastro único decidem. O
        // savepoint evita abortar a transação de quem chamou.
        try {
            DB::transaction(fn () => $this->write($id, $carrier));
        } catch (QueryException $e) {
            if ($e->getCode() === '23505') {
                throw new CarrierAlreadyRegisteredException;
            }
            throw $e;
        }
    }

    private function write(string $id, CarrierEntity $carrier): void
    {
        Carrier::updateOrCreate(
            ['id' => $id],
            [
                'id' => $id,
                'name' => $carrier->name,
                'legal_name' => $carrier->legalName ?: null,
                'cnpj' => $carrier->cnpj,
                'origin_city' => $carrier->originCity,
                'origin_uf' => $carrier->originState,
                'status' => $carrier->status,
                'contact_name' => $carrier->contactName,
                'contact_phone' => $carrier->contactPhone,
                'contact_email' => $carrier->contactEmail,
                'created_at' => $carrier->createdAt ?: now(),
                'updated_at' => $carrier->updatedAt ?: now(),
            ]
        );
    }

    public function delete(string $id): void
    {
        // As chaves estrangeiras para carriers são restritas: se outra empresa
        // passou a usar a transportadora entre a checagem e a exclusão, o
        // banco recusa em vez de apagar os dados dela em cascata.
        try {
            DB::transaction(fn () => Carrier::destroy($id));
        } catch (QueryException $e) {
            // 23001 restrict_violation (FK RESTRICT) e 23503 foreign_key_violation.
            if (in_array($e->getCode(), ['23001', '23503'], true)) {
                throw new CarrierInUseException;
            }
            throw $e;
        }
    }

    private function toEntity(Carrier $model): CarrierEntity
    {
        return new CarrierEntity(
            id: $model->id,
            name: $model->name,
            cnpj: $model->cnpj,
            originCity: $model->origin_city,
            originState: $model->origin_uf,
            status: $model->status,
            contactName: $model->contact_name ?? '',
            contactPhone: $model->contact_phone ?? '',
            contactEmail: $model->contact_email ?? '',
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
            legalName: $model->legal_name ?? '',
        );
    }
}
