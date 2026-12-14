import { useMemo, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { CheckCircle2, ChevronDown, Clock, Loader2, Sparkles, Trophy, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, fmtCurr } from "@/lib/utils";
import { FilterChips } from "@/shared/components/molecules/ListToolbar";
import { duration, ease, spring } from "@/shared/motion";

export interface Offer {
  carrier_id: string;
  carrier_name: string;
  deadline: number;
  freight_value: number;
  fees: number;
  final_value: number;
  fees_breakdown: { type: string; amount: number }[];
}

type SortKey = "preco" | "prazo" | "custo";

/** Mesmo critério de custo-benefício que a tela já usava. */
const costBenefit = (o: Offer) => o.final_value / Math.max(1, o.deadline);

const SORTERS: Record<SortKey, (a: Offer, b: Offer) => number> = {
  preco: (a, b) => a.final_value - b.final_value || a.deadline - b.deadline,
  prazo: (a, b) => a.deadline - b.deadline || a.final_value - b.final_value,
  custo: (a, b) => costBenefit(a) - costBenefit(b),
};

const days = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;

interface OfferListProps {
  offers: Offer[];
  contractable: boolean;
  /** Transportadora já contratada nesta cotação, se houver. */
  contractedCarrierId?: string | null;
  pendingCarrierId?: string | null;
  onContract: (carrierId: string) => void;
}

export function OfferList({
  offers,
  contractable,
  contractedCarrierId,
  pendingCarrierId,
  onContract,
}: OfferListProps) {
  const [sort, setSort] = useState<SortKey>("preco");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const best = useMemo(() => {
    const by = (k: SortKey) => [...offers].sort(SORTERS[k])[0]?.carrier_id;
    return { preco: by("preco"), prazo: by("prazo"), custo: by("custo") };
  }, [offers]);

  const sorted = useMemo(() => [...offers].sort(SORTERS[sort]), [offers, sort]);
  const cheapest = offers.length ? Math.min(...offers.map((o) => o.final_value)) : 0;

  return (
    <section aria-label="Ofertas das transportadoras" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          {offers.length} {offers.length === 1 ? "oferta" : "ofertas"}
        </h2>
        <FilterChips
          label="Ordenar ofertas"
          value={sort}
          onChange={setSort}
          options={[
            { value: "preco", label: "Menor preço" },
            { value: "prazo", label: "Menor prazo" },
            { value: "custo", label: "Custo-benefício" },
          ]}
        />
      </div>

      <LayoutGroup>
        <ul className="space-y-2.5">
          {sorted.map((o) => {
            // Fecha sozinho quando a cotação deixa de aceitar contratação (acabou
            // de ser contratada ou expirou): senão o "Confirmar" ficava na tela.
            const isConfirming = contractable && confirming === o.carrier_id;
            const isContracted = contractedCarrierId === o.carrier_id;
            const isPending = pendingCarrierId === o.carrier_id;
            const isOpen = expanded === o.carrier_id;
            const diff = o.final_value - cheapest;
            const tags = [
              best.preco === o.carrier_id && {
                icon: Trophy,
                label: "Mais barato",
                cls: "bg-success/12 text-success",
              },
              best.prazo === o.carrier_id && {
                icon: Zap,
                label: "Mais rápido",
                cls: "bg-info/12 text-info",
              },
              best.custo === o.carrier_id && {
                icon: Sparkles,
                label: "Custo-benefício",
                cls: "bg-primary/10 text-primary",
              },
            ].filter(Boolean) as { icon: typeof Trophy; label: string; cls: string }[];

            return (
              <motion.li
                key={o.carrier_id}
                layout="position"
                transition={spring.gentle}
                className={cn(
                  "overflow-hidden rounded-lg border bg-card transition-[border-color,box-shadow] duration-(--dur-base)",
                  isContracted
                    ? "border-success/50 ring-1 ring-success/30"
                    : isConfirming
                      ? "border-primary/50 shadow-md"
                      : "border-border/70 hover:border-border hover:shadow-xs",
                )}
              >
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{o.carrier_name}</p>
                      {tags.map((t) => (
                        <span
                          key={t.label}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium",
                            t.cls,
                          )}
                        >
                          <t.icon className="h-3 w-3" /> {t.label}
                        </span>
                      ))}
                      {isContracted && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-success px-2 py-0.5 text-2xs font-medium text-success-foreground">
                          <CheckCircle2 className="h-3 w-3" /> Contratada
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> {days(o.deadline)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : o.carrier_id)}
                        aria-expanded={isOpen}
                        className="inline-flex items-center gap-0.5 rounded hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="num">
                          Frete {fmtCurr(o.freight_value)} + taxas {fmtCurr(o.fees)}
                        </span>
                        <ChevronDown
                          className={cn(
                            "h-3.5 w-3.5 transition-transform duration-(--dur-base)",
                            isOpen && "rotate-180",
                          )}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="num text-xl font-semibold tracking-tight">
                        {fmtCurr(o.final_value)}
                      </p>
                      <p className="num text-2xs text-muted-foreground">
                        {diff > 0.005 ? `+${fmtCurr(diff)} que o mais barato` : "menor valor"}
                      </p>
                    </div>
                    {contractable && !isConfirming && (
                      <Button
                        variant={best.preco === o.carrier_id ? "default" : "outline"}
                        onClick={() => setConfirming(o.carrier_id)}
                        disabled={!!pendingCarrierId}
                      >
                        Contratar
                      </Button>
                    )}
                  </div>
                </div>

                {/* Composição das taxas. */}
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: duration.base, ease: ease.out }}
                      className="overflow-hidden"
                    >
                      <dl className="mx-4 mb-4 grid gap-x-6 gap-y-1 rounded-md bg-surface-sunken px-3 py-2.5 text-xs sm:grid-cols-2">
                        <div className="flex justify-between gap-3">
                          <dt className="text-muted-foreground">Frete-peso</dt>
                          <dd className="num">{fmtCurr(o.freight_value)}</dd>
                        </div>
                        {(o.fees_breakdown ?? []).map((f) => (
                          <div key={f.type} className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">{f.type}</dt>
                            <dd className="num">{fmtCurr(f.amount)}</dd>
                          </div>
                        ))}
                      </dl>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Confirmação dentro do próprio cartão: sem modal, sem perder o contexto. */}
                <AnimatePresence initial={false}>
                  {isConfirming && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: duration.base, ease: ease.out }}
                      className="overflow-hidden"
                    >
                      <div className="flex flex-col gap-3 border-t bg-primary-subtle px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm">
                          Contratar <strong>{o.carrier_name}</strong> por{" "}
                          <strong className="num">{fmtCurr(o.final_value)}</strong>, entrega em{" "}
                          {days(o.deadline)}?
                          <span className="block text-xs text-muted-foreground">
                            A solicitação de coleta é gerada em seguida.
                          </span>
                        </p>
                        <div className="flex shrink-0 gap-2">
                          <Button
                            variant="ghost"
                            onClick={() => setConfirming(null)}
                            disabled={isPending}
                          >
                            Voltar
                          </Button>
                          <Button
                            autoFocus
                            onClick={() => onContract(o.carrier_id)}
                            disabled={isPending}
                          >
                            {isPending && <Loader2 className="animate-spin" />}
                            {isPending ? "Contratando…" : "Confirmar contratação"}
                          </Button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            );
          })}
        </ul>
      </LayoutGroup>
    </section>
  );
}
