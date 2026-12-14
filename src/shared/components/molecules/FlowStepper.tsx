import { motion } from "motion/react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { duration, ease } from "@/shared/motion";
import { HEX_CLIP } from "@/shared/components/atoms/HexAvatar";

export interface FlowStep {
  id: string;
  label: string;
  description?: string;
}

interface FlowStepperProps {
  steps: FlowStep[];
  /** Índice da etapa atual. Anteriores contam como concluídas. */
  current: number;
  /** Permite voltar a uma etapa concluída clicando nela. */
  onStepClick?: (index: number) => void;
  className?: string;
}

/**
 * Os “elos” do fluxo logístico: cada etapa é um hexágono (da logo) e o elo
 * entre elas se preenche quando a etapa anterior termina.
 * Mesmo componente na nova cotação, na contratação e no rastreamento.
 */
export function FlowStepper({ steps, current, onStepClick, className }: FlowStepperProps) {
  return (
    <nav aria-label="Etapas" className={cn("w-full", className)}>
      <ol className="flex w-full items-start">
        {steps.map((step, i) => {
          const done = i < current;
          const active = i === current;
          const clickable = !!onStepClick && done;
          const Node = clickable ? "button" : "div";
          return (
            <li key={step.id} className={cn("flex min-w-0 items-start", i > 0 && "flex-1")}>
              {i > 0 && (
                // Elo: trilho cinza com o preenchimento azul por cima.
                <div className="relative mx-2 mt-[15px] h-0.5 min-w-4 flex-1 overflow-hidden rounded-full bg-border sm:mx-3">
                  <motion.div
                    className="absolute inset-0 origin-left rounded-full bg-primary"
                    initial={false}
                    animate={{ scaleX: i <= current ? 1 : 0 }}
                    transition={{ duration: duration.slow, ease: ease.out }}
                  />
                </div>
              )}
              <Node
                {...(clickable ? { type: "button" as const, onClick: () => onStepClick(i) } : {})}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "group flex shrink-0 flex-col items-center gap-1.5 text-center",
                  clickable &&
                    "cursor-pointer rounded-md focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <span className="relative flex h-8 w-9 items-center justify-center">
                  <span
                    aria-hidden="true"
                    style={{ clipPath: HEX_CLIP }}
                    className={cn(
                      "absolute inset-0 transition-colors duration-(--dur-base)",
                      done || active ? "bg-primary" : "bg-border",
                    )}
                  />
                  <span
                    aria-hidden="true"
                    style={{ clipPath: HEX_CLIP }}
                    className={cn(
                      "absolute inset-[2px] transition-colors duration-(--dur-base)",
                      done ? "bg-primary" : "bg-background",
                    )}
                  />
                  <span
                    className={cn(
                      "num relative text-xs font-semibold",
                      done
                        ? "text-primary-foreground"
                        : active
                          ? "text-primary"
                          : "text-muted-foreground",
                    )}
                  >
                    {done ? (
                      <motion.span
                        initial={{ scale: 0.5, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: duration.base, ease: ease.out }}
                        className="flex"
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={3} />
                      </motion.span>
                    ) : (
                      i + 1
                    )}
                  </span>
                </span>
                <span className="max-w-28 space-y-0.5">
                  <span
                    className={cn(
                      "block text-xs font-medium leading-tight transition-colors",
                      active ? "text-foreground" : "text-muted-foreground",
                      clickable && "group-hover:text-foreground",
                    )}
                  >
                    {step.label}
                  </span>
                  {step.description && (
                    <span className="hidden text-2xs leading-tight text-muted-foreground sm:block">
                      {step.description}
                    </span>
                  )}
                </span>
              </Node>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
