import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  /** Botões da página. A ação principal vai por último (fica à direita). */
  actions?: ReactNode;
  /** Busca e filtros da lista. Ficam logo abaixo do título. */
  toolbar?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, actions, toolbar, className }: PageHeaderProps) {
  return (
    <div className={cn("space-y-4 pb-5", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground">
            {title}
          </h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
      </div>
      {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
    </div>
  );
}
