<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\FreightTable as FreightTableEntity;
use App\Domain\Repositories\FreightTableRepository;
use App\Infrastructure\Persistence\TextMatch;
use App\Models\Carrier;
use App\Models\FreightTable;
use App\Models\FreightTableFee;
use App\Models\FreightTableRoute;
use App\Models\FreightTableWeightRange;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EloquentFreightTableRepository implements FreightTableRepository
{
    public function findById(string $companyId, string $id): ?FreightTableEntity
    {
        $model = FreightTable::with(['routes.weightRanges', 'fees'])
            ->where('company_id', $companyId)
            ->find($id);
        if (! $model) {
            return null;
        }

        return $this->toEntity($model);
    }

    public function findByCarrier(string $companyId, string $carrierId): array
    {
        return FreightTable::with(['routes.weightRanges', 'fees'])
            ->where('company_id', $companyId)
            ->where('carrier_id', $carrierId)
            ->get()
            ->map(fn ($m) => $this->toEntity($m))
            ->all();
    }

    public function findActiveByCarrierAndRoute(string $companyId, string $carrierId, string $originCity, string $destCity, string $destState): ?FreightTableEntity
    {
        $table = FreightTable::with(['routes.weightRanges', 'fees'])
            ->where('company_id', $companyId)
            ->where('carrier_id', $carrierId)
            ->where('status', 'Ativa')
            ->whereHas('routes', function ($q) use ($destCity, $destState) {
                // UF gravada sempre em maiúsculas (save e importação); a
                // consulta normaliza o lado de quem pergunta e o índice da
                // rota continua servindo.
                $q->where('destination_uf', strtoupper($destState));
                TextMatch::equals($q, 'destination_city', $destCity);
            })
            // Mais de uma tabela ativa para a mesma transportadora (vigências
            // diferentes, ou unificação do cadastro): escolha determinística —
            // a vigente hoje e, entre elas, a de início mais recente.
            ->orderByRaw('CASE WHEN valid_from <= ? AND valid_until >= ? THEN 0 ELSE 1 END', [now()->toDateString(), now()->toDateString()])
            ->orderByDesc('valid_from')
            ->first();

        if (! $table) {
            return null;
        }

        return $this->toEntity($table);
    }

    public function findAll(string $companyId, array $filters = []): array
    {
        $query = FreightTable::with(['routes.weightRanges', 'fees'])
            ->where('company_id', $companyId);

        if (! empty($filters['carrier_id'])) {
            $query->where('carrier_id', $filters['carrier_id']);
        }
        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        return $query->get()
            ->map(fn ($m) => $this->toEntity($m))
            ->all();
    }

    public function save(FreightTableEntity $table): void
    {
        $id = $table->id ?? Str::orderedUuid()->toString();

        DB::transaction(function () use ($id, $table) {
            FreightTable::updateOrCreate(
                ['id' => $id],
                [
                    'id' => $id,
                    'company_id' => $table->companyId,
                    'carrier_id' => $table->carrierId,
                    'name' => $table->name,
                    'valid_from' => $table->validityStart,
                    'valid_until' => $table->validityEnd,
                    'status' => $table->status,
                    'created_at' => $table->createdAt ?: now(),
                    'updated_at' => $table->updatedAt ?: now(),
                ]
            );

            $carrier = Carrier::find($table->carrierId);
            $originUf = strtoupper($carrier->origin_uf ?? 'SP');

            if (! empty($table->routes)) {
                FreightTableRoute::where('freight_table_id', $id)->delete();
                FreightTableWeightRange::whereHas('route', fn ($q) => $q->where('freight_table_id', $id))->delete();

                foreach ($table->routes as $idx => $route) {
                    $routeModel = FreightTableRoute::create([
                        'id' => Str::orderedUuid()->toString(),
                        'freight_table_id' => $id,
                        'origin_city' => $table->originCity,
                        'origin_uf' => $originUf,
                        'destination_city' => $route['city'],
                        // Em maiúsculas; UF ausente continua nula e o banco recusa.
                        'destination_uf' => isset($route['state']) ? strtoupper(trim((string) $route['state'])) : null,
                    ]);

                    $routeRanges = $route['weightRanges'] ?? [];
                    foreach ($routeRanges as $wr) {
                        $deadline = $wr['deadline'] ?? ($route['deadline'] ?? 1);
                        FreightTableWeightRange::create([
                            'id' => Str::orderedUuid()->toString(),
                            'freight_table_route_id' => $routeModel->id,
                            'min_weight' => $wr['start'],
                            'max_weight' => $wr['end'],
                            'freight_value' => $wr['value'],
                            'deadline_days' => $deadline,
                        ]);
                    }
                }
            }

            if (! empty($table->fees)) {
                FreightTableFee::where('freight_table_id', $id)->delete();

                foreach ($table->fees as $fee) {
                    FreightTableFee::create([
                        'id' => Str::orderedUuid()->toString(),
                        'freight_table_id' => $id,
                        'fee_type' => $fee['type'],
                        'value' => $fee['value'],
                        'is_percentage' => ($fee['percentage'] ?? 0) > 0,
                    ]);
                }
            }
        });
    }

    public function delete(string $companyId, string $id): void
    {
        FreightTable::where('company_id', $companyId)
            ->where('id', $id)
            ->delete();
    }

    private function toEntity(FreightTable $model): FreightTableEntity
    {
        $routes = $model->routes->map(function ($route) {
            $weightRanges = $route->weightRanges->map(function ($wr) {
                return [
                    'start' => (float) $wr->min_weight,
                    'end' => (float) $wr->max_weight,
                    'value' => (float) $wr->freight_value,
                    'deadline' => (int) $wr->deadline_days,
                ];
            })->toArray();

            return [
                'city' => $route->destination_city,
                'state' => $route->destination_uf,
                'deadline' => $weightRanges[0]['deadline'] ?? 1,
                'weightRanges' => $weightRanges,
            ];
        })->toArray();

        $fees = $model->fees->map(function ($fee) {
            return [
                'type' => $fee->fee_type,
                'value' => (float) $fee->value,
                'percentage' => $fee->is_percentage ? (float) $fee->value : 0,
            ];
        })->toArray();

        return new FreightTableEntity(
            id: $model->id,
            companyId: $model->company_id,
            name: $model->name,
            carrierId: $model->carrier_id,
            originCity: $model->routes->first()->origin_city ?? '',
            validityStart: $model->valid_from,
            validityEnd: $model->valid_until,
            status: $model->status,
            routes: $routes,
            fees: $fees,
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
        );
    }
}
