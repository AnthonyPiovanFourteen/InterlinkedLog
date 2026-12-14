import { Link, useRouterState } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Moon, Search, Sun } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTheme } from "@/hooks/use-theme";
import { breadcrumbFor } from "@/shared/navigation";
import { duration, ease } from "@/shared/motion";
import { ChatLauncher } from "@/shared/components/organisms/SupportChat";
import { NotificationBell } from "@/shared/components/organisms/NotificationBell";
import { RouteProgress } from "@/shared/components/atoms/RouteProgress";
import { useCommandPalette, useModKey } from "@/shared/components/organisms/CommandPalette";

export function AppHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const crumbs = breadcrumbFor(pathname);
  const { setOpen } = useCommandPalette();
  const { resolved, toggle } = useTheme();
  const mod = useModKey();

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <SidebarTrigger className="-ml-1.5 text-muted-foreground hover:text-foreground" />
      <Separator orientation="vertical" className="h-4" />

      <nav aria-label="Você está em" className="flex min-w-0 items-center text-sm">
        <ol className="flex min-w-0 items-center gap-1">
          <li className={crumbs.length > 0 ? "hidden sm:block" : undefined}>
            {crumbs.length === 0 ? (
              <span aria-current="page" className="font-medium text-foreground">
                {pathname === "/" ? "Painel" : "Página não encontrada"}
              </span>
            ) : (
              <Link
                to="/"
                className="rounded px-1 text-muted-foreground transition-colors duration-(--dur-fast) hover:text-foreground"
              >
                Painel
              </Link>
            )}
          </li>
          <AnimatePresence initial={false} mode="popLayout">
            {crumbs.map((c, i) => {
              const last = i === crumbs.length - 1;
              return (
                <motion.li
                  key={c.url}
                  layout="position"
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: duration.base, ease: ease.out }}
                  className={
                    // No celular só a página atual aparece.
                    last ? "flex min-w-0 items-center gap-1" : "hidden items-center gap-1 sm:flex"
                  }
                >
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 text-muted-foreground/60 ${i === 0 ? "hidden sm:block" : ""}`}
                  />
                  {last ? (
                    <span aria-current="page" className="truncate font-medium text-foreground">
                      {c.title}
                    </span>
                  ) : (
                    <Link
                      to={c.url}
                      className="rounded px-1 text-muted-foreground transition-colors duration-(--dur-fast) hover:text-foreground"
                    >
                      {c.title}
                    </Link>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      </nav>

      <div className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group hidden h-8 w-56 items-center gap-2 rounded-md border border-input bg-surface-sunken px-2.5 text-xs text-muted-foreground transition-[border-color,background-color,box-shadow] duration-(--dur-fast) hover:border-primary/40 hover:bg-background focus-visible:ring-2 focus-visible:ring-ring md:flex lg:w-64"
        >
          <Search className="h-3.5 w-3.5 transition-colors duration-(--dur-fast) group-hover:text-primary" />
          <span className="flex-1 text-left">Buscar ou ir para…</span>
          <kbd className="kbd">{mod} K</kbd>
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 md:hidden"
          onClick={() => setOpen(true)}
          aria-label="Buscar"
        >
          <Search className="h-4 w-4 text-muted-foreground" />
        </Button>

        <ChatLauncher />
        <NotificationBell />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 overflow-hidden"
              onClick={toggle}
              aria-label={resolved === "dark" ? "Usar tema claro" : "Usar tema escuro"}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={resolved}
                  initial={{ y: 10, opacity: 0, rotate: -30 }}
                  animate={{ y: 0, opacity: 1, rotate: 0 }}
                  exit={{ y: -10, opacity: 0, rotate: 30 }}
                  transition={{ duration: duration.fast, ease: ease.out }}
                  className="inline-flex"
                >
                  {resolved === "dark" ? (
                    <Moon className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <Sun className="h-4 w-4 text-muted-foreground" />
                  )}
                </motion.span>
              </AnimatePresence>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {resolved === "dark" ? "Tema claro" : "Tema escuro"}
          </TooltipContent>
        </Tooltip>
      </div>

      <RouteProgress />
    </header>
  );
}
