import { Skeleton } from "@/components/ui/skeleton";

/**
 * Silhueta do app enquanto a sessão é verificada. Tem as mesmas medidas da
 * sidebar e do header reais, então nada “pula” quando o conteúdo chega.
 */
export function AppShellSkeleton() {
  return (
    <div className="flex min-h-screen w-full bg-background" aria-busy="true" aria-live="polite">
      <span className="sr-only">Carregando o painel…</span>
      <aside className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-3">
          <img src="/logo-mark.png" alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-2 w-16" />
          </div>
        </div>
        <div className="flex-1 space-y-6 px-3 py-4">
          {[6, 1, 3].map((n, g) => (
            <div key={g} className="space-y-2.5">
              <Skeleton className="h-2 w-14" />
              {Array.from({ length: n }).map((_, i) => (
                <div key={i} className="flex items-center gap-2.5 px-2">
                  <Skeleton className="h-4 w-4" />
                  <Skeleton className="h-3" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center gap-3 border-b border-border px-4">
          <Skeleton className="h-6 w-6" />
          <Skeleton className="h-3 w-28" />
          <Skeleton className="ml-auto hidden h-8 w-56 md:block" />
          <Skeleton className="h-8 w-8" />
        </div>
        <div className="mx-auto w-full max-w-[1600px] space-y-6 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          <div className="space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-3.5 w-72" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[104px] rounded-lg" />
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Skeleton className="h-64 rounded-lg" />
            <Skeleton className="h-64 rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}
