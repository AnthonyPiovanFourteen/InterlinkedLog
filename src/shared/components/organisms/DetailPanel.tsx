import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/**
 * Painel lateral padrão para ver ou editar UM registro.
 *
 * Regra da casa:
 *  - ver/editar um registro (fatura, documento, contratação, rastreio) → DetailPanel;
 *  - confirmar algo ou criar algo curto (2–4 campos) → Dialog / AlertDialog.
 *
 * Cabeçalho e rodapé ficam fixos; só o corpo rola. Assim o botão de salvar
 * nunca some num formulário longo.
 */
interface DetailPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Status, código ou outro selo ao lado do título. */
  badge?: ReactNode;
  /** Ações do rodapé. A principal vai por último. */
  footer?: ReactNode;
  size?: "md" | "lg" | "xl";
  children: ReactNode;
  className?: string;
}

const widths = {
  md: "sm:max-w-md",
  lg: "sm:max-w-xl",
  xl: "sm:max-w-3xl",
};

export function DetailPanel({
  open,
  onOpenChange,
  title,
  description,
  badge,
  footer,
  size = "lg",
  children,
  className,
}: DetailPanelProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className={cn(
          "flex w-full flex-col gap-0 p-0 duration-(--dur-slow) ease-(--ease-out)",
          widths[size],
          className,
        )}
      >
        <header className="shrink-0 border-b px-5 pb-4 pt-5 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="text-base font-semibold tracking-tight">{title}</SheetTitle>
            {badge}
          </div>
          {description ? (
            <SheetDescription className="mt-1 text-xs">{description}</SheetDescription>
          ) : (
            <SheetDescription className="sr-only">Detalhes do registro</SheetDescription>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          {children}
        </div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-surface-sunken px-5 py-3">
            {footer}
          </footer>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Par rótulo/valor para o corpo do painel, em grade de 2 colunas. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  );
}
