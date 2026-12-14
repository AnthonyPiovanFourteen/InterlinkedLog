import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Inbox, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { duration, ease } from "@/shared/motion";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  /** Diz o que fazer em seguida, não só que não há nada. */
  description?: ReactNode;
  action?: ReactNode;
  /** `compact` para dentro de cards pequenos; `default` para páginas e tabelas. */
  size?: "default" | "compact";
  className?: string;
}

/**
 * Dois hexágonos entrelaçados, como na logo, com o ícone do contexto no meio.
 * O traço usa as cores do tema, então funciona no claro e no escuro.
 */
function HexMark({ icon: Icon, compact }: { icon: LucideIcon; compact: boolean }) {
  const s = compact ? 56 : 72;
  return (
    <div className="relative" style={{ width: s * 1.35, height: s }} aria-hidden="true">
      <svg
        viewBox="0 0 100 74"
        className="absolute inset-0 h-full w-full overflow-visible"
        fill="none"
        strokeLinejoin="round"
      >
        <path
          d="M8 37 21 14h26l13 23-13 23H21Z"
          className="fill-primary/[0.06] stroke-primary/25"
          strokeWidth="2"
        />
        <path
          d="M40 37 53 14h26l13 23-13 23H53Z"
          className="fill-background stroke-primary/45"
          strokeWidth="2"
        />
      </svg>
      <Icon
        className="absolute text-primary"
        style={{
          width: s * 0.36,
          height: s * 0.36,
          left: "66%",
          top: "50%",
          translate: "-50% -50%",
        }}
        strokeWidth={1.75}
      />
    </div>
  );
}

export function EmptyState({
  icon = Inbox,
  title,
  description,
  action,
  size = "default",
  className,
}: EmptyStateProps) {
  const compact = size === "compact";
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: duration.slow, ease: ease.out }}
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <HexMark icon={icon} compact={compact} />
      <div className={cn("max-w-sm", compact ? "space-y-0.5" : "mt-1 space-y-1")}>
        <p className={cn("font-medium text-foreground", compact ? "text-sm" : "text-base")}>
          {title}
        </p>
        {description && (
          <p className={cn("text-muted-foreground", compact ? "text-xs" : "text-sm")}>
            {description}
          </p>
        )}
      </div>
      {action && <div className={compact ? "mt-1" : "mt-2"}>{action}</div>}
    </motion.div>
  );
}
