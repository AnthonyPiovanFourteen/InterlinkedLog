import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatNotificationDate, notificationTypeLabel } from "@/lib/notifications";
import { toast } from "sonner";

interface AppNotification {
  id: string;
  contract_id: string | null;
  type: string;
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
}

export function NotificationBell() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const countQuery = useQuery({
    queryKey: ["notifications-unread"],
    queryFn: () =>
      api.get<{ data: { count: number } }>("/notifications/unread-count").then((r) => r.data.count),
    refetchInterval: 60_000,
  });

  const listQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<{ data: AppNotification[] }>("/notifications").then((r) => r.data),
    enabled: open,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    queryClient.invalidateQueries({ queryKey: ["notifications-unread"] });
  };

  const readMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/${id}/read`),
    onSuccess: refresh,
    onError: (err: Error) => toast.error(err.message),
  });

  const readAllMutation = useMutation({
    mutationFn: () => api.post("/notifications/read-all"),
    onSuccess: refresh,
    onError: (err: Error) => toast.error(err.message),
  });

  const count = countQuery.data ?? 0;
  const notifications = listQuery.data ?? [];

  // Balança o sino uma vez quando chega notificação nova — nunca em loop,
  // e não na primeira carga (o usuário acabou de abrir a página).
  const bell = useAnimationControls();
  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    if (countQuery.data === undefined) return;
    if (prevCount.current !== null && count > prevCount.current) {
      void bell.start({
        rotate: [0, -14, 11, -7, 4, 0],
        transition: { duration: 0.6, ease: "easeOut" },
      });
    }
    prevCount.current = count;
  }, [count, countQuery.data, bell]);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="relative h-8 w-8"
        onClick={() => setOpen(true)}
        aria-label={count > 0 ? `Notificações: ${count} não lidas` : "Notificações"}
      >
        <motion.span animate={bell} style={{ originY: 0.15 }} className="inline-flex">
          <Bell className="h-4 w-4 text-muted-foreground" />
        </motion.span>
        <AnimatePresence>
          {count > 0 && (
            <motion.span
              key="badge"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ type: "spring", stiffness: 600, damping: 30 }}
              className="num absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold text-destructive-foreground ring-2 ring-background"
            >
              {count > 9 ? "9+" : count}
            </motion.span>
          )}
        </AnimatePresence>
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Notificações</SheetTitle>
            <SheetDescription>
              Entregas, ocorrências, atrasos e comprovantes da sua empresa.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-3 px-4 pb-8">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{count} não lida(s)</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => readAllMutation.mutate()}
                disabled={readAllMutation.isPending || count === 0}
              >
                <CheckCheck className="mr-1 h-4 w-4" /> Marcar todas
              </Button>
            </div>

            {listQuery.isLoading ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Carregando...</p>
            ) : notifications.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma notificação.</p>
            ) : (
              notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  className={cn(
                    "w-full rounded-md border border-border p-3 text-left transition-colors hover:bg-muted/40",
                    notification.read_at === null && "border-primary/30 bg-primary/5",
                  )}
                  onClick={() => {
                    if (notification.read_at === null) readMutation.mutate(notification.id);
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium">{notification.title}</span>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {notificationTypeLabel(notification.type)}
                    </Badge>
                  </div>
                  {notification.body ? (
                    <p className="mt-1 text-xs text-muted-foreground">{notification.body}</p>
                  ) : null}
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {formatNotificationDate(notification.created_at)}
                  </p>
                </button>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
