import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Award,
  ClipboardCheck,
  Clock,
  DollarSign,
  FilePlus2,
  FileText,
  Percent,
  PiggyBank,
  Truck,
} from "lucide-react";
import { useQueries } from "@tanstack/react-query";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { MetricCard } from "@/shared/components/molecules/MetricCard";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { TodayBand } from "@/features/painel/TodayBand";
import { RoutesCard } from "@/features/painel/RoutesCard";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";
import { QUOTATION_STATUS, chartAnimation, seriesColor, tooltipProps } from "@/lib/chart-theme";

interface DashboardData {
  quotations_count: number;
  contracts_count: number;
  total_savings: number;
  total_contracted: number;
  avg_delivery_time: number;
  top_carrier: string;
  carrier_distribution: Record<string, number>;
  conversion_rate: number;
  avg_ticket: number;
  quotations_by_status: Record<string, number>;
}

interface DetailedData {
  carrier_ranking: { carrier: string; contracts: number; total_value: number }[];
  top_routes: { route: string; count: number }[];
}

const fmtPct = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const fmtDays = (n: number) =>
  `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${n === 1 ? "dia" : "dias"}`;

function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Painel · InterlinkedLog" }] }),
  component: PainelPage,
});

function SectionTitle({ id, children }: { id: string; children: string }) {
  return (
    <h2 id={id} className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
      {children}
    </h2>
  );
}

function PainelPage() {
  const { user, isAdmin } = useAuth();
  const results = useQueries({
    queries: [
      {
        queryKey: ["dashboard"],
        queryFn: () => api.get<{ data: DashboardData }>("/reports/dashboard").then((r) => r.data),
      },
      {
        queryKey: ["detailed"],
        queryFn: () => api.get<{ data: DetailedData }>("/reports/detailed").then((r) => r.data),
      },
    ],
  });

  const dashboard = results[0].data;
  const detailed = results[1].data;
  const isLoading = results[0].isLoading;
  const firstName = user?.name?.split(" ")[0];
  const today = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="space-y-8">
      <PageHeader
        className="pb-0"
        title={firstName ? `${greeting()}, ${firstName}` : "Painel"}
        subtitle={<span className="inline-block first-letter:uppercase">{today}</span>}
        actions={
          <Button asChild>
            <Link to="/cotacoes/nova">
              <FilePlus2 /> Nova cotação
            </Link>
          </Button>
        }
      />

      {/* 1 — o que pede ação agora */}
      <TodayBand isAdmin={isAdmin} />

      {/* 2 — indicadores do mês */}
      <section aria-labelledby="indicadores" className="space-y-3">
        <SectionTitle id="indicadores">Este mês</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Cotações"
            value={dashboard?.quotations_count ?? 0}
            loading={isLoading}
            icon={FileText}
          />
          <MetricCard
            label="Contratações"
            value={dashboard?.contracts_count ?? 0}
            loading={isLoading}
            icon={ClipboardCheck}
          />
          <MetricCard
            label="Valor em frete"
            value={dashboard?.total_contracted ?? 0}
            format={fmtCurr}
            loading={isLoading}
            icon={DollarSign}
          />
          <MetricCard
            label="Transportadora top"
            value={dashboard?.top_carrier || "—"}
            loading={isLoading}
            icon={Award}
          />
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard
            size="compact"
            label="Conversão"
            value={dashboard?.conversion_rate ?? 0}
            format={fmtPct}
            progress={dashboard?.conversion_rate ?? 0}
            loading={isLoading}
            icon={Percent}
          />
          <MetricCard
            size="compact"
            label="Ticket médio"
            value={dashboard?.avg_ticket ?? 0}
            format={fmtCurr}
            hint="por frete contratado"
            loading={isLoading}
            icon={DollarSign}
          />
          <MetricCard
            size="compact"
            label="Economia"
            value={dashboard?.total_savings ?? 0}
            format={fmtCurr}
            hint="maior cotação − escolhida"
            loading={isLoading}
            icon={PiggyBank}
          />
          <MetricCard
            size="compact"
            label="Prazo médio"
            value={dashboard?.avg_delivery_time ?? 0}
            format={fmtDays}
            hint="da coleta à entrega"
            loading={isLoading}
            icon={Clock}
          />
        </div>
      </section>

      {/* 3 — análises */}
      <section aria-labelledby="analises" className="space-y-3">
        <SectionTitle id="analises">Análises</SectionTitle>
        <div className="grid gap-4 lg:grid-cols-2">
          <StatusCard data={dashboard?.quotations_by_status} loading={isLoading} />
          <CarriersCard data={detailed?.carrier_ranking} loading={results[1].isLoading} />
        </div>
        {results[1].isLoading ? (
          <Skeleton className="h-[380px] rounded-lg" />
        ) : (
          <RoutesCard routes={detailed?.top_routes ?? []} />
        )}
      </section>
    </div>
  );
}

/* --------------------------------------------------------------- status */

function StatusCard({
  data,
  loading,
}: {
  data: Record<string, number> | undefined;
  loading: boolean;
}) {
  const entries = Object.entries(data ?? {})
    .filter(([, v]) => v > 0)
    .map(([k, v], i) => ({
      key: k,
      name: QUOTATION_STATUS[k]?.label ?? k,
      value: v,
      color: QUOTATION_STATUS[k]?.color ?? seriesColor(i),
    }));
  const total = entries.reduce((s, e) => s + e.value, 0);

  return (
    <Card className="border-border/70 shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Cotações por status</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-[200px] rounded-lg" />
        ) : entries.length === 0 ? (
          <EmptyState
            size="compact"
            icon={FileText}
            title="Sem cotações no período"
            description="Os status aparecem aqui assim que a primeira cotação for criada."
          />
        ) : (
          <div className="flex flex-col items-center gap-6 sm:flex-row">
            <div className="relative h-[180px] w-[180px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={entries}
                    dataKey="value"
                    innerRadius={58}
                    outerRadius={84}
                    paddingAngle={entries.length > 1 ? 2 : 0}
                    stroke="var(--card)"
                    strokeWidth={2}
                    {...chartAnimation}
                  >
                    {entries.map((e) => (
                      <Cell key={e.key} fill={e.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    {...tooltipProps}
                    formatter={(v: number, n: string) => [`${v} cotações`, n]}
                  />
                </PieChart>
              </ResponsiveContainer>
              {/* Total no centro do anel: a leitura principal sem precisar somar. */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="num text-2xl font-semibold">{total}</span>
                <span className="text-2xs text-muted-foreground">cotações</span>
              </div>
            </div>
            <ul className="w-full flex-1 space-y-2.5 text-sm">
              {entries.map((e) => (
                <li key={e.key} className="flex items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: e.color }}
                  />
                  <span className="text-muted-foreground">{e.name}</span>
                  <span className="num ml-auto font-medium">{e.value}</span>
                  <span className="num w-10 text-right text-xs text-muted-foreground">
                    {Math.round((e.value / total) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* --------------------------------------------------------- transportadoras */

function CarriersCard({
  data,
  loading,
}: {
  data: DetailedData["carrier_ranking"] | undefined;
  loading: boolean;
}) {
  const top = (data ?? []).slice(0, 5);
  const max = Math.max(1, ...top.map((c) => c.contracts));

  return (
    <Card className="border-border/70 shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Transportadoras mais usadas</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-[200px] rounded-lg" />
        ) : top.length === 0 ? (
          <EmptyState
            size="compact"
            icon={Truck}
            title="Nenhum frete contratado ainda"
            description="O ranking aparece após a primeira contratação."
          />
        ) : (
          <ol className="space-y-3.5">
            {top.map((c, i) => (
              <li key={c.carrier} className="space-y-1.5">
                <div className="flex items-baseline gap-3 text-sm">
                  <span className="num w-4 text-xs text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{c.carrier}</span>
                  <span className="num text-xs text-muted-foreground">
                    {c.contracts} {c.contracts === 1 ? "frete" : "fretes"}
                  </span>
                  <span className="num w-24 text-right font-medium">{fmtCurr(c.total_value)}</span>
                </div>
                <div className="ml-7 h-1.5 overflow-hidden rounded-full bg-muted">
                  {/* A líder em cor cheia; as demais no mesmo azul, mais claro. */}
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.max(3, (c.contracts / max) * 100)}%`,
                      opacity: i === 0 ? 1 : 0.4,
                    }}
                  />
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
