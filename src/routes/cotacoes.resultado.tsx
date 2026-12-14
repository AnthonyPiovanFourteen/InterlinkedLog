import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, FileQuestion, PackageSearch } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge, statusLabel } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FlowStepper } from "@/shared/components/molecules/FlowStepper";
import { OfferList, type Offer } from "@/features/cotacoes/OfferList";
import { MODAL_LABELS, OPERATION_LABELS } from "@/features/cotacoes/form";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";

interface QuotationDetail {
  id: string;
  quote_number: string | null;
  nf_number: string;
  origin_city: string;
  destination_city: string;
  destination_state: string;
  collection_date: string | null;
  modal: string | null;
  operation_type: string | null;
  freight_condition: string | null;
  origin_street: string | null;
  origin_number: string | null;
  destination_street: string | null;
  destination_number: string | null;
  weight: number;
  volume: number;
  billable_weight: number;
  cubage_weight: number;
  cargo_value: number;
  status: string;
  valid_until: string;
  items: { id: string; description: string; quantity: number }[];
  results: Offer[];
}

function fmtDay(value: string | null): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

const kg = (n: number) => `${Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`;

const QUOTE_STEPS = [
  { id: "cotacao", label: "Cotação", description: "Dados da carga" },
  { id: "ofertas", label: "Ofertas", description: "Escolha a transportadora" },
  { id: "contratacao", label: "Contratação", description: "Frete fechado" },
  { id: "entrega", label: "Entrega", description: "Coleta e rastreio" },
];

export const Route = createFileRoute("/cotacoes/resultado")({
  head: () => ({ meta: [{ title: "Resultado · InterlinkedLog" }] }),
  component: Resultado,
  validateSearch: (s: Record<string, unknown>) => ({ id: s.id as string }),
});

function Resultado() {
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [justContracted, setJustContracted] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["quotation", id],
    queryFn: () => api.get<{ data: QuotationDetail }>(`/quotations/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  // A API de contratos não informa a cotação de origem: a transportadora
  // escolhida só é destacada logo após contratar nesta tela.
  const contractedCarrierId = justContracted;

  const contractMutation = useMutation({
    mutationFn: (carrier_id: string) => api.post("/contracts", { quotation_id: id, carrier_id }),
    onSuccess: (_res, carrierId) => {
      setJustContracted(carrierId);
      const name = data?.results.find((r) => r.carrier_id === carrierId)?.carrier_name;
      toast.success(`Frete contratado com ${name ?? "a transportadora"}.`, {
        description: "A solicitação de coleta já está disponível.",
        action: { label: "Ver contratação", onClick: () => navigate({ to: "/contratacoes" }) },
      });
      void queryClient.invalidateQueries({ queryKey: ["quotation", id] });
      void queryClient.invalidateQueries({ queryKey: ["contracts"] });
      void queryClient.invalidateQueries({ queryKey: ["quotations"] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
      // Recusou porque a cotação mudou (expirou, foi contratada em outra aba):
      // recarrega para o status novo fechar o "Confirmar".
      void queryClient.invalidateQueries({ queryKey: ["quotation", id] });
    },
  });

  if (isLoading)
    return (
      <div className="space-y-5" aria-busy="true">
        <span className="sr-only">Carregando resultados…</span>
        <div className="space-y-2">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-20 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[84px] w-full rounded-lg" />
        ))}
      </div>
    );

  if (!data)
    return (
      <EmptyState
        icon={FileQuestion}
        title="Cotação não encontrada"
        description="Ela pode ter sido removida ou o link está incompleto."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/cotacoes">Ver todas as cotações</Link>
          </Button>
        }
      />
    );

  const isContractable = data.status === "VALIDA" && !justContracted;
  const isContracted = data.status === "CONTRATADA" || !!justContracted;
  const offers = data.results ?? [];

  const facts: [string, string][] = [
    ["Peso faturável", kg(data.billable_weight)],
    ["Peso real", kg(data.weight)],
    ["Peso cubado", kg(data.cubage_weight)],
    ["Mercadoria", fmtCurr(data.cargo_value)],
    ["Coleta", fmtDay(data.collection_date)],
    ["Modal", MODAL_LABELS[data.modal ?? ""] ?? "Qualquer"],
    ["Operação", OPERATION_LABELS[data.operation_type ?? ""] ?? "Qualquer"],
    ["Válida até", fmtDay(data.valid_until)],
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${data.origin_city} → ${data.destination_city}/${data.destination_state}`}
        subtitle={`${data.quote_number ?? "Cotação"} · NF ${data.nf_number}`}
        actions={
          <>
            <StatusBadge status={isContracted ? "CONTRATADA" : data.status} />
            <Button variant="outline" asChild>
              <Link to="/cotacoes">
                <ArrowLeft /> Cotações
              </Link>
            </Button>
          </>
        }
        className="pb-0"
      />

      {(data.status === "VALIDA" || isContracted) && (
        <Card className="border-border/70 shadow-none">
          <CardContent className="px-4 py-4 sm:px-8">
            <FlowStepper current={isContracted ? 3 : 1} steps={QUOTE_STEPS} />
          </CardContent>
        </Card>
      )}

      {/* Fatos da carga em uma faixa só, fácil de escanear. */}
      <Card className="border-border/70 shadow-none">
        <CardContent className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-4 lg:grid-cols-8">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                {label}
              </p>
              <p className="num truncate text-sm font-medium">{value}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {isContracted && (
        <div className="flex flex-col gap-3 rounded-lg border border-success/30 bg-success/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            <span className="font-medium text-success">Frete contratado.</span>{" "}
            <span className="text-muted-foreground">
              Registre o CT-e e acompanhe a coleta na contratação.
            </span>
          </p>
          <Button asChild size="sm" variant="outline">
            <Link to="/contratacoes">
              Ir para contratações <ArrowRight />
            </Link>
          </Button>
        </div>
      )}

      {!isContractable && !isContracted && (
        <div className="rounded-lg border bg-surface-sunken px-4 py-3 text-sm text-muted-foreground">
          Esta cotação está{" "}
          <span className="font-medium text-foreground">{statusLabel(data.status)}</span> e não
          aceita novas contratações.{" "}
          <Link to="/cotacoes/nova" className="font-medium text-primary hover:underline">
            Fazer nova cotação
          </Link>
        </div>
      )}

      {offers.length === 0 ? (
        <Card className="border-border/70 shadow-none">
          <EmptyState
            icon={PackageSearch}
            title="Nenhuma transportadora atende esta rota"
            description="Confira os CEPs ou cadastre tabelas de frete que cubram este destino."
            action={
              <Button asChild size="sm" variant="outline">
                <Link to="/transportadoras">Ver transportadoras</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <OfferList
          offers={offers}
          contractable={isContractable}
          contractedCarrierId={contractedCarrierId}
          pendingCarrierId={contractMutation.isPending ? contractMutation.variables : null}
          onContract={(carrierId) => contractMutation.mutate(carrierId)}
        />
      )}
    </div>
  );
}
