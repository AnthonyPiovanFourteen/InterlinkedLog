import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, Clock, KeyRound, Lock, Sparkles, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  AssistantSection,
  InboundWebhookSection,
  NotificationsSection,
  OutboundWebhookSection,
  QuotationSection,
  type SupportSettings,
} from "@/features/configuracoes/sections";

export const Route = createFileRoute("/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações · InterlinkedLog" }] }),
  component: ConfiguracoesPage,
});

const SECTIONS = [
  { id: "cotacoes", label: "Cotações", icon: Clock },
  { id: "notificacoes", label: "Notificações", icon: Bell },
  { id: "ia", label: "IA do chat", icon: Sparkles },
  { id: "webhook-saida", label: "Webhook de saída", icon: Webhook },
  { id: "webhook-entrada", label: "Webhook de entrada", icon: KeyRound },
];

/** Destaca no índice a seção que está na tela. */
function useActiveSection() {
  const [active, setActive] = useState(SECTIONS[0].id);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  });
  return active;
}

function ConfiguracoesPage() {
  const { isAdmin } = useAuth();
  const active = useActiveSection();
  const { data: settings, isLoading } = useQuery({
    queryKey: ["support-settings"],
    queryFn: () => api.get<{ data: SupportSettings }>("/support/settings").then((r) => r.data),
    enabled: isAdmin,
  });

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="Configurações" />
        <Card className="border-border/70 shadow-none">
          <EmptyState
            icon={Lock}
            title="Acesso restrito a administradores"
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/">Voltar ao painel</Link>
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Configurações"
        subtitle="Como a sua empresa usa a plataforma: validade das cotações, alertas, IA e integrações."
      />
      <div className="grid gap-8 lg:grid-cols-[12rem_1fr]">
        <nav aria-label="Seções" className="hidden lg:block">
          <ul className="sticky top-20 space-y-0.5">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-(--dur-fast)",
                    active === s.id
                      ? "bg-primary-subtle font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <s.icon className="h-4 w-4" /> {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-5">
          <QuotationSection icon={Clock} />
          <NotificationsSection icon={Bell} />
          {isLoading || !settings ? (
            <>
              <Skeleton className="h-48 rounded-lg" />
              <Skeleton className="h-64 rounded-lg" />
            </>
          ) : (
            <>
              <AssistantSection icon={Sparkles} settings={settings} />
              <OutboundWebhookSection icon={Webhook} settings={settings} />
            </>
          )}
          <InboundWebhookSection icon={KeyRound} />
        </div>
      </div>
    </div>
  );
}
