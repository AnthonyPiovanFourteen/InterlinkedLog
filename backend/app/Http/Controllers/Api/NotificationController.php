<?php

namespace App\Http\Controllers\Api;

use App\Domain\Entities\AppNotification;
use App\Domain\Repositories\AppNotificationRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;

class NotificationController extends Controller
{
    public function __construct(private AppNotificationRepository $notifications) {}

    public function index(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), ['unread' => 'sometimes|boolean']);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $notifications = $this->notifications->findByCompany(
            (string) $request->attributes->get('company_id'),
            ['unread' => $request->boolean('unread')],
        );

        return response()->json([
            'data' => array_map(fn (AppNotification $n) => $this->data($n), $notifications),
        ]);
    }

    public function unreadCount(Request $request): JsonResponse
    {
        return response()->json([
            'data' => [
                'count' => $this->notifications->unreadCount(
                    (string) $request->attributes->get('company_id'),
                ),
            ],
        ]);
    }

    public function markRead(Request $request, string $id): JsonResponse
    {
        $companyId = (string) $request->attributes->get('company_id');
        $notification = $this->notifications->findById($id);

        if (! $notification || $notification->companyId !== $companyId) {
            return response()->json(['message' => 'Notificação não encontrada'], 404);
        }

        if ($notification->readAt === null) {
            $notification = $notification->withReadAt(now()->toIso8601String());
            $this->notifications->save($notification);
        }

        return response()->json(['data' => $this->data($notification)]);
    }

    public function markAllRead(Request $request): JsonResponse
    {
        $count = $this->notifications->markAllRead(
            (string) $request->attributes->get('company_id'),
            now()->toIso8601String(),
        );

        return response()->json(['data' => ['updated' => $count]]);
    }

    /** @return array<string, mixed> */
    private function data(AppNotification $n): array
    {
        return [
            'id' => $n->id,
            'contract_id' => $n->contractId,
            'type' => $n->type,
            'title' => $n->title,
            'body' => $n->body,
            'read_at' => $n->readAt,
            'created_at' => $n->createdAt,
        ];
    }
}
