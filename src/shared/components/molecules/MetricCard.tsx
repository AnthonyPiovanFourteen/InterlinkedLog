import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import { TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface MetricCardProps {
  label: string;
  /** Número (anima na primeira carga) ou texto pronto. */
  value: number | string | null | undefined;
  /** Como mostrar o número: moeda, porcentagem, "x dias"… */
  format?: (n: number) => string;
  loading?: boolean;
  delta?: { value: string; positive?: boolean; label?: string };
  icon?: LucideIcon;
  hint?: string;
  /** 0–100: barra fina abaixo do valor (ex.: taxa de conversão). */
  progress?: number;
  /** `compact` para a segunda fileira de indicadores, menos destacada. */
  size?: "default" | "compact";
  className?: string;
}

const defaultFormat = (n: number) => n.toLocaleString("pt-BR");

/**
 * Conta de 0 até o valor uma única vez, quando o dado chega. Atualizações
 * depois disso trocam o número direto — contador que reanima a cada refetch
 * chama atenção para nada.
 */
function useCountUp(target: number | null, format: (n: number) => string) {
  const reduce = useReducedMotion();
  const done = useRef(false);
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (target === null) return;
    if (done.current || reduce || target === 0) {
      done.current = true;
      setText(format(target));
      return;
    }
    done.current = true;
    const isInt = Number.isInteger(target);
    const controls = animate(0, target, {
      duration: 0.7,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (v) => setText(format(isInt ? Math.round(v) : v)),
    });
    return () => controls.stop();
  }, [target, format, reduce]);

  return text;
}

export function MetricCard({
  label,
  value,
  format = defaultFormat,
  loading,
  delta,
  icon: Icon,
  hint,
  progress,
  size = "default",
  className,
}: MetricCardProps) {
  const numeric = typeof value === "number" ? value : null;
  const counted = useCountUp(loading ? null : numeric, format);
  const display = numeric !== null ? (counted ?? format(numeric)) : (value ?? "—");
  const compact = size === "compact";

  return (
    <Card
      className={cn(
        "border-border/70 shadow-none transition-[border-color,box-shadow] duration-(--dur-base) hover:border-border hover:shadow-xs",
        className,
      )}
    >
      <CardContent className={compact ? "p-4" : "p-5"}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground",
              )}
            >
              {compact && Icon && <Icon className="h-3.5 w-3.5" />}
              {label}
            </p>
            {loading ? (
              <Skeleton className={compact ? "h-6 w-24" : "h-7 w-28"} />
            ) : (
              <p
                className={cn(
                  "num truncate font-semibold tracking-tight text-foreground",
                  compact ? "text-xl" : "text-2xl",
                )}
                title={typeof display === "string" ? display : undefined}
              >
                {display}
              </p>
            )}
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
          {!compact && Icon && (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Icon className="h-4 w-4" />
            </div>
          )}
        </div>

        {progress !== undefined && (
          <div
            className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={Math.round(progress)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={label}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-700 ease-(--ease-out)"
              style={{ width: loading ? "0%" : `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
        )}

        {delta && (
          <div
            className={cn(
              "mt-3 inline-flex items-center gap-1 text-xs font-medium",
              delta.positive ? "text-success" : "text-destructive",
            )}
          >
            {delta.positive ? (
              <TrendingUp className="h-3 w-3" />
            ) : (
              <TrendingDown className="h-3 w-3" />
            )}
            <span className="num">{delta.value}</span>
            <span className="font-normal text-muted-foreground">
              {delta.label ?? "vs mês anterior"}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
