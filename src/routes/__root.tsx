import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useNavigate,
  useRouterState,
  HeadContent,
  Scripts,
  redirect,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/shared/components/organisms/AppSidebar";
import { AppHeader } from "@/shared/components/organisms/AppHeader";
import { Toaster } from "@/components/ui/sonner";
import { MotionConfig, motion } from "motion/react";
import { ThemeProvider, themeInitScript } from "@/hooks/use-theme";
import { CommandPaletteProvider } from "@/shared/components/organisms/CommandPalette";
import { AppShellSkeleton } from "@/shared/components/organisms/AppShellSkeleton";
import { pageEnter } from "@/shared/motion";
import { SystemPage } from "@/shared/components/organisms/SystemPage";
import { Button } from "@/components/ui/button";
import { MapPinOff, RotateCw, TriangleAlert } from "lucide-react";

const HOME = "/";

function NotFoundComponent() {
  return (
    <SystemPage
      code="404"
      icon={MapPinOff}
      title="Esta página não existe"
      description="O endereço pode ter mudado ou sido digitado errado. Use a busca para chegar onde queria."
      actions={
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to={HOME}>Voltar ao painel</Link>
          </Button>
          <Button variant="outline" onClick={() => window.history.back()}>
            Página anterior
          </Button>
        </div>
      }
    />
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  return (
    <SystemPage
      icon={TriangleAlert}
      title="Algo deu errado ao carregar esta página"
      description="Pode ser uma instabilidade momentânea. Tente de novo; se continuar, avise o suporte com os detalhes abaixo."
      actions={
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              void router.invalidate();
              reset();
            }}
          >
            <RotateCw /> Tentar novamente
          </Button>
          <Button asChild variant="outline">
            <a href="/">Voltar ao painel</a>
          </Button>
        </div>
      }
    >
      {error?.message && (
        <details className="mt-6 w-full max-w-md rounded-lg border bg-surface-sunken px-4 py-3 text-left text-xs">
          <summary className="cursor-pointer font-medium text-muted-foreground">
            Detalhes técnicos
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-muted-foreground">
            {error.message}
          </pre>
        </details>
      )}
    </SystemPage>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "InterlinkedLog · Plataforma SaaS de Fretes" },
      {
        name: "description",
        content: "Cotação, contratação e rastreamento de fretes para pequenas e médias empresas.",
      },
      { property: "og:title", content: "InterlinkedLog" },
      {
        property: "og:description",
        content: "SaaS logístico para cotação, contratação e rastreamento de fretes.",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/logo.png" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", href: "/logo-mark.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function AppLayout() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (!loading && !user && pathname !== "/login") {
      navigate({ to: "/login", replace: true });
    }
  }, [loading, user, pathname, navigate]);

  // Enquanto a sessão é verificada (ou o redirecionamento para o login não
  // aconteceu), mostra o esqueleto do próprio app em vez de um spinner.
  if (loading || !user) return <AppShellSkeleton />;

  return (
    <SidebarProvider>
      <CommandPaletteProvider>
        <div className="flex min-h-screen w-full bg-background">
          <AppSidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <AppHeader />
            <main id="conteudo" className="flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
              {/* Remonta por rota: cada página entra com o mesmo movimento curto. */}
              <motion.div key={pathname} {...pageEnter} className="mx-auto w-full max-w-[1600px]">
                <Outlet />
              </motion.div>
            </main>
          </div>
        </div>
      </CommandPaletteProvider>
    </SidebarProvider>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isLogin = pathname.startsWith("/login");

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            {isLogin ? <Outlet /> : <AppLayout />}
            <Toaster />
          </AuthProvider>
        </MotionConfig>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
