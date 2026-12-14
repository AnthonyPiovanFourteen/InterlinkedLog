import { useContext, type ReactNode } from "react";
import { SidebarContext } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/shared/components/molecules/EmptyState";

/**
 * Página para estados do sistema (404, erro inesperado). Fora do layout do
 * app traz a marca e ocupa a tela; dentro dele, só o conteúdo.
 */
export function SystemPage({
  code,
  icon,
  title,
  description,
  actions,
  children,
}: {
  code?: string;
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  actions: ReactNode;
  children?: ReactNode;
}) {
  // Dentro do app (sidebar e header já na tela) não repete a marca nem ocupa a tela toda.
  const embedded = useContext(SidebarContext) !== null;
  const Body = embedded ? "div" : "main";
  return (
    <div
      className={cn("flex flex-col bg-background", embedded ? "min-h-[65vh]" : "min-h-screen px-6")}
    >
      {!embedded && (
        <header className="flex h-16 items-center">
          <a href="/" className="flex items-center gap-2.5 rounded-md">
            <img
              src="/logo-mark.png"
              alt=""
              aria-hidden="true"
              className="h-8 w-8 object-contain"
            />
            <span className="text-sm font-semibold tracking-tight">
              Interlinked<span className="text-primary">Log</span>
            </span>
          </a>
        </header>
      )}
      {/* Dentro do app já existe um <main>: não aninha outro. */}
      <Body
        className={cn("flex flex-1 flex-col items-center justify-center", !embedded && "pb-16")}
      >
        {code && (
          <p className="num mb-2 text-sm font-medium tracking-widest text-muted-foreground">
            {code}
          </p>
        )}
        <EmptyState icon={icon} title={title} description={description} action={actions} />
        {children}
      </Body>
    </div>
  );
}
