<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\TrackingEvent as TrackingEventEntity;
use App\Domain\Repositories\TrackingEventRepository;
use App\Models\TrackingEvent;
use Illuminate\Support\Str;

class EloquentTrackingEventRepository implements TrackingEventRepository
{
    public function findByContract(string $contractId): array
    {
        return TrackingEvent::where('contract_id', $contractId)
            ->get()
            ->map(fn ($m) => $this->toEntity($m))
            ->all();
    }

    public function save(TrackingEventEntity $event): void
    {
        // Evento vindo da API é identificado pela chave da transportadora, não
        // pelo nosso id: assim o sincronismo pode rodar quantas vezes quiser
        // sem duplicar nem trocar o id que o frontend já conhece.
        $model = $event->externalId !== null
            ? TrackingEvent::firstOrNew([
                'contract_id' => $event->contractId,
                'external_id' => $event->externalId,
            ])
            : TrackingEvent::find($event->id);

        if (! $model) {
            $model = new TrackingEvent;
        }

        if (! $model->exists) {
            $model->id = $model->id ?: ($event->id ?? Str::orderedUuid()->toString());
            $model->contract_id = $event->contractId;
            $model->external_id = $event->externalId;
        }

        $model->fill([
            'title' => $event->title,
            'date' => $event->date,
            'time' => $event->time,
            'observation' => $event->observation,
            'origin' => $event->origin,
        ]);

        $model->save();
    }

    private function toEntity(TrackingEvent $model): TrackingEventEntity
    {
        return new TrackingEventEntity(
            id: $model->id,
            contractId: $model->contract_id,
            title: $model->title,
            date: $model->date,
            time: $model->time,
            observation: $model->observation ?? '',
            createdAt: $model->created_at?->toIso8601String() ?? '',
            origin: $model->origin ?? TrackingEventEntity::ORIGIN_MANUAL,
            externalId: $model->external_id,
        );
    }
}
