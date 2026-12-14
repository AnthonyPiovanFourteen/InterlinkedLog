import { motion } from "motion/react";
import { AlertTriangle, Check, MapPin, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { eventKind, fmtEventWhen, sortEvents } from "@/lib/tracking";
import { HEX_CLIP } from "@/shared/components/atoms/HexAvatar";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { duration, ease } from "@/shared/motion";

export interface TimelineEvent {
  id?: string;
  title: string;
  date: string;
  time: string;
  observation?: string | null;
}

const kindStyle = {
  delivered: { ring: "bg-success", fill: "bg-success", icon: Check, text: "text-white" },
  incident: {
    ring: "bg-destructive",
    fill: "bg-destructive/12",
    icon: AlertTriangle,
    text: "text-destructive",
  },
  progress: { ring: "bg-primary", fill: "bg-primary", icon: Truck, text: "text-white" },
} as const;

/**
 * Linha do tempo vertical, do evento mais recente para o mais antigo.
 * O mais recente ganha o marcador em hexágono cheio e um cartão de destaque;
 * os anteriores ficam discretos, para o olho bater primeiro no “agora”.
 */
export function TrackingTimeline({ events }: { events: TimelineEvent[] }) {
  if (events.length === 0) {
    return (
      <EmptyState
        size="compact"
        icon={MapPin}
        title="Nenhum evento ainda"
        description="Os eventos aparecem aqui quando a transportadora atualiza o rastreio ou alguém registra um."
      />
    );
  }

  const ordered = sortEvents(events).reverse();

  return (
    <ol className="relative">
      {ordered.map((e, i) => {
        const latest = i === 0;
        const last = i === ordered.length - 1;
        const kind = eventKind(e.title);
        const style = kindStyle[kind];
        const Icon = style.icon;
        return (
          <motion.li
            key={e.id ?? `${e.date}-${e.time}-${i}`}
            initial={latest ? { opacity: 0, y: -6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: duration.slow, ease: ease.out }}
            className="relative flex gap-3 pb-5 last:pb-0"
          >
            {!last && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-[17px] top-8 -bottom-0 w-px",
                  latest ? "bg-gradient-to-b from-primary/50 to-border" : "bg-border",
                )}
              />
            )}

            {/* Marcador em hexágono: cheio no evento atual, vazado nos anteriores. */}
            <span className="relative mt-0.5 flex h-8 w-9 shrink-0 items-center justify-center">
              <span
                aria-hidden="true"
                style={{ clipPath: HEX_CLIP }}
                className={cn("absolute inset-0", latest ? style.ring : "bg-border")}
              />
              <span
                aria-hidden="true"
                style={{ clipPath: HEX_CLIP }}
                className={cn(
                  "absolute inset-[2px]",
                  latest ? style.fill : kind === "incident" ? "bg-destructive/10" : "bg-background",
                )}
              />
              {latest ? (
                <Icon className={cn("relative h-3.5 w-3.5", style.text)} strokeWidth={2.5} />
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative h-1.5 w-1.5 rounded-full",
                    kind === "incident" ? "bg-destructive" : "bg-muted-foreground/50",
                  )}
                />
              )}
            </span>

            <div
              className={cn(
                "min-w-0 flex-1",
                latest && "rounded-lg border bg-surface-sunken/60 px-3 py-2.5",
                latest && kind === "incident" && "border-destructive/30 bg-destructive/5",
                latest && kind === "delivered" && "border-success/30 bg-success/5",
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p
                  className={cn(
                    "text-sm",
                    latest ? "font-semibold text-foreground" : "font-medium text-foreground/85",
                    kind === "incident" && "text-destructive",
                  )}
                >
                  {e.title}
                </p>
                <time
                  className="num text-xs text-muted-foreground"
                  dateTime={`${e.date}T${e.time}`}
                >
                  {fmtEventWhen(e.date, e.time)}
                </time>
              </div>
              {e.observation && (
                <p className="mt-0.5 text-xs text-muted-foreground">{e.observation}</p>
              )}
              {latest && (
                <p className="mt-1 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Última atualização
                </p>
              )}
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}
