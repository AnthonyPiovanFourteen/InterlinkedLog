import { Link } from "@tanstack/react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  CalendarClock,
  CheckCircle2,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { cn, fmtCurr } from "@/lib/utils";
import { isExpiringSoon, isLate, isMissingCte } from "@/lib/attention";
import type { TrackedCargo } from "@/features/rastreamento/types";
import type { InvoiceSummary } from "@/features/faturas/types";
import { duration, ease } from "@/shared/motion";

interface QuoteLite {
  status: string;
  valid_until: string;
}

interface ContractLite {
  status: string;
  cte_number: string | null;
}

type Tone = "destructive" | "warning" | "info";

interface Task {
  id: string;
  count: number;
  label: string;
  detail: string;
  icon: LucideIcon;
  tone: Tone;
  link: React.ReactElement<{ className?: string; children?: React.ReactNode }>;
}

const toneStyles: Record<Tone, { icon: string; count: string }> = {
  destructive: { icon: "bg-destructive/10 text-destructive", count: "text-destructive" },
  warning: { icon: "bg-warning/15 text-warning-foreground dark:text-warning", count: "" },
  info: { icon: "bg-primary/10 text-primary", count: "" },
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * Faixa "Pede atenção": só o que exige ação, cada item levando à lista já
 * filtrada. Quando não há nada, diz isso com calma em vez de mostrar zeros.
 */
export function TodayBand({ isAdmin }: { isAdmin: boolean }) {
  const [quotes, contracts, tracking] = useQueries({
    queries: [
      {
        queryKey: ["quotations", "all", ""],
        queryFn: () => api.get<{ data: QuoteLite[] }>("/quotations").then((r) => r.data),
      },
      {
        queryKey: ["contracts"],
        queryFn: () => api.get<{ data: ContractLite[] }>("/contracts").then((r) => r.data),
      },
      {
        queryKey: ["tracking"],
        queryFn: () => api.get<{ data: TrackedCargo[] }>("/tracking").then((r) => r.data),
      },
    ],
  });

  const invoices = useQuery({
    queryKey: ["invoice-summary"],
    queryFn: () =>
      api.get<{ data: InvoiceSummary }>("/carrier-invoices/summary").then((r) => r.data),
    enabled: isAdmin,
  });

  const loading =
    quotes.isLoading ||
    contracts.isLoading ||
    tracking.isLoading ||
    (isAdmin && invoices.isLoading);

  const expiring = (quotes.data ?? []).filter((q) => isExpiringSoon(q)).length;
  const late = (tracking.data ?? []).filter((c) => isLate(c)).length;
  const noCte = (contracts.data ?? []).filter(isMissingCte).length;
  const inv = invoices.data;
  const invoiceCount = inv ? inv.overdue_count + inv.due_soon_count : 0;

  const tasks: Task[] = [
    {
      id: "atrasadas",
      count: late,
      label: plural(late, "entrega atrasada", "entregas atrasadas"),
      detail: "Coletadas há mais tempo que o prazo",
      icon: AlertTriangle,
      tone: "destructive" as Tone,
      link: <Link to="/rastreamento" search={{ filtro: "atrasadas" }} />,
    },
    {
      id: "faturas",
      count: invoiceCount,
      label: plural(invoiceCount, "fatura a pagar", "faturas a pagar"),
      detail:
        inv && inv.overdue_count > 0
          ? `${inv.overdue_count} vencida(s) · ${fmtCurr(inv.overdue_total + inv.due_soon_total)}`
          : inv
            ? `Vencem em breve · ${fmtCurr(inv.due_soon_total)}`
            : "",
      icon: Receipt,
      tone: (inv && inv.overdue_count > 0 ? "destructive" : "warning") as Tone,
      link: <Link to="/faturas" />,
    },
    {
      id: "vencendo",
      count: expiring,
      label: plural(expiring, "cotação vencendo", "cotações vencendo"),
      detail: "Válidas por no máximo 2 dias",
      icon: CalendarClock,
      tone: "warning" as Tone,
      link: <Link to="/cotacoes" search={{ status: "vencendo" }} />,
    },
    {
      id: "cte",
      count: noCte,
      label: plural(noCte, "frete sem CT-e", "fretes sem CT-e"),
      detail: "Registre quando a transportadora enviar",
      icon: Barcode,
      tone: "info" as Tone,
      link: <Link to="/contratacoes" search={{ filtro: "sem-cte" }} />,
    },
  ].filter((t) => t.count > 0 && (t.id !== "faturas" || isAdmin));

  return (
    <section aria-labelledby="hoje-titulo" className="space-y-3">
      <h2
        id="hoje-titulo"
        className="text-2xs font-medium uppercase tracking-wider text-muted-foreground"
      >
        Pede atenção
      </h2>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[72px] rounded-lg" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex items-center gap-3 rounded-lg border border-success/25 bg-success/5 px-4 py-3"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
          <p className="text-sm">
            <span className="font-medium">Tudo em dia.</span>{" "}
            <span className="text-muted-foreground">
              Nenhuma entrega atrasada, cotação vencendo ou frete sem CT-e.
            </span>
          </p>
        </motion.div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
          {tasks.map((t, i) => {
            const style = toneStyles[t.tone];
            return (
              <motion.li
                key={t.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                // Escalonamento curto e só nesta faixa: ela é a primeira leitura da página.
                transition={{ duration: duration.base, ease: ease.out, delay: i * 0.04 }}
              >
                <TaskLink link={t.link}>
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                      style.icon,
                    )}
                  >
                    <t.icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">
                      <span className={cn("num font-semibold", style.count)}>{t.count}</span>{" "}
                      {t.label}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{t.detail}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-[opacity,transform] duration-(--dur-base) group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100" />
                </TaskLink>
              </motion.li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TaskLink({ link, children }: { link: Task["link"]; children: React.ReactNode }) {
  const Comp = link.type as React.ElementType;
  return (
    <Comp
      {...link.props}
      className="group flex h-full items-center gap-3 rounded-lg border border-border/70 bg-card px-4 py-3 transition-[border-color,box-shadow] duration-(--dur-base) hover:border-primary/40 hover:shadow-xs focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </Comp>
  );
}
