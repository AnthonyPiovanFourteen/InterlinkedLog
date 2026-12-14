import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Barcode,
  ClipboardCheck,
  FileDown,
  Loader2,
  SearchX,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { Field } from "@/shared/components/molecules/Field";
import { FlowStepper } from "@/shared/components/molecules/FlowStepper";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { DetailPanel, DetailRow } from "@/shared/components/organisms/DetailPanel";
import { RouteMap } from "@/shared/components/organisms/RouteMap";
import { TrackingTimeline } from "@/shared/components/organisms/TrackingTimeline";
import type { TrackedCargo } from "@/features/rastreamento/types";
import { api } from "@/lib/api";
import { fmtCurr, fmtDate } from "@/lib/utils";
import { downloadFromApi } from "@/lib/download";
import { DELIVERY_STEPS, deliveryStage, isCancellable } from "@/lib/tracking";
import { isMissingCte } from "@/lib/attention";

interface ContractItem {
  id: string;
  nf_number: string;
  carrier_name: string;
  final_value: number;
  status: string;
  document_number: string;
  cte_number: string | null;
  origin_city: string;
  destination_city: string;
  deadline: number;
  created_at: string;
}

type StatusFilter = "all" | "andamento" | "sem-cte" | "entregue" | "cancelado";

const FILTERS: StatusFilter[] = ["all", "andamento", "sem-cte", "entregue", "cancelado"];

const matchesFilter = (c: ContractItem, f: StatusFilter) =>
  f === "all" ||
  (f === "entregue" && c.status === "Entregue") ||
  (f === "cancelado" && c.status === "Cancelado") ||
  (f === "sem-cte" && isMissingCte(c)) ||
  (f === "andamento" && c.status !== "Entregue" && c.status !== "Cancelado");

const columns: Column<ContractItem>[] = [
  {
    id: "nf",
    header: "NF",
    cell: (c) => <span className="font-medium">{c.nf_number}</span>,
    sortValue: (c) => c.nf_number,
  },
  {
    id: "transp",
    header: "Transportadora",
    cell: (c) => c.carrier_name,
    sortValue: (c) => c.carrier_name,
  },
  {
    id: "rota",
    header: "Rota",
    cell: (c) => (
      <span className="text-muted-foreground">
        {c.origin_city} → {c.destination_city}
      </span>
    ),
    sortValue: (c) => c.destination_city,
  },
  {
    id: "valor",
    header: "Valor",
    align: "right",
    cell: (c) => <span className="font-medium">{fmtCurr(c.final_value)}</span>,
    sortValue: (c) => c.final_value,
  },
  {
    id: "status",
    header: "Status",
    cell: (c) => <StatusBadge status={c.status} />,
    sortValue: (c) => c.status,
    mobile: "trailing",
  },
  {
    id: "cte",
    header: "CT-e",
    cell: (c) =>
      c.cte_number ? (
        <span className="num text-sm">{c.cte_number}</span>
      ) : (
        <span className="text-xs text-muted-foreground">Aguardando</span>
      ),
    sortValue: (c) => c.cte_number,
  },
  {
    id: "data",
    header: "Contratado em",
    cell: (c) => <span className="num text-muted-foreground">{fmtDate(c.created_at)}</span>,
    sortValue: (c) => c.created_at,
    mobile: "hidden",
  },
];

export const Route = createFileRoute("/contratacoes")({
  head: () => ({ meta: [{ title: "Contratações · InterlinkedLog" }] }),
  component: ContratacoesPage,
  validateSearch: (s: Record<string, unknown>): { filtro?: StatusFilter } =>
    FILTERS.includes(s.filtro as StatusFilter) ? { filtro: s.filtro as StatusFilter } : {},
});

function ContratacoesPage() {
  // Guarda só o id: o registro exibido sai sempre da lista mais recente,
  // então o painel reflete na hora o CT-e registrado ou o cancelamento.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const initial = Route.useSearch();
  const [filter, setFilter] = useState<StatusFilter>(initial.filtro ?? "all");
  const [touchedId, setTouchedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => api.get<{ data: ContractItem[] }>("/contracts").then((r) => r.data),
  });

  const all = data ?? [];
  const selected = all.find((c) => c.id === selectedId) ?? null;

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (c) =>
        matchesFilter(c, filter) &&
        (!q ||
          c.nf_number.toLowerCase().includes(q) ||
          c.carrier_name.toLowerCase().includes(q) ||
          c.destination_city.toLowerCase().includes(q) ||
          (c.cte_number ?? "").toLowerCase().includes(q)),
    );
  }, [all, filter, search]);

  const count = (f: StatusFilter) => all.filter((c) => matchesFilter(c, f)).length;
  const filtered = search !== "" || filter !== "all";

  return (
    <div>
      <PageHeader
        title="Contratações"
        subtitle="Fretes fechados: registre o CT-e, baixe a solicitação de coleta e acompanhe a entrega."
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar NF, transportadora ou CT-e"
            />
            <FilterChips
              label="Filtrar por situação"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "Todas", count: all.length },
                { value: "andamento", label: "Em andamento", count: count("andamento") },
                { value: "sem-cte", label: "Sem CT-e", count: count("sem-cte") },
                { value: "entregue", label: "Entregues", count: count("entregue") },
                { value: "cancelado", label: "Canceladas", count: count("cancelado") },
              ]}
            />
          </>
        }
      />

      <DataTable
        data={items}
        columns={columns}
        rowKey={(c) => c.id}
        loading={isLoading}
        caption="Contratações"
        initialSort={{ id: "data", dir: "desc" }}
        highlightKey={touchedId}
        onRowClick={(c) => setSelectedId(c.id)}
        rowActionLabel={(c) => `Abrir contratação da NF ${c.nf_number}`}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhuma contratação com esses filtros"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={ClipboardCheck}
              title="Nenhum frete contratado ainda"
              description="Compare ofertas em uma cotação e contrate a melhor — ela aparece aqui."
              action={
                <Button asChild size="sm">
                  <Link to="/cotacoes">Ver cotações</Link>
                </Button>
              }
            />
          )
        }
      />

      <ContractPanel
        contract={selected}
        onClose={() => setSelectedId(null)}
        onChanged={(id) => setTouchedId(id)}
      />
    </div>
  );
}

function ContractPanel({
  contract: current,
  onClose,
  onChanged,
}: {
  contract: ContractItem | null;
  onClose: () => void;
  onChanged: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  // Mantém o último registro durante a animação de fechamento do painel.
  const last = useRef(current);
  if (current) last.current = current;
  const contract = current ?? last.current;
  const [cteInput, setCteInput] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [downloading, setDownloading] = useState(false);

  // Eventos de rastreio desta contratação (mesma consulta da tela de rastreamento).
  const tracking = useQuery({
    queryKey: ["tracking"],
    queryFn: () => api.get<{ data: TrackedCargo[] }>("/tracking").then((r) => r.data),
    enabled: !!contract,
  });
  const cargo = tracking.data?.find((t) => t.contract_id === contract?.id);

  const cteMutation = useMutation({
    mutationFn: ({ id, cte_number }: { id: string; cte_number: string }) =>
      api.patch(`/contracts/${id}/cte`, { cte_number }),
    onSuccess: (_r, v) => {
      void queryClient.invalidateQueries({ queryKey: ["contracts"] });
      setCteInput("");
      onChanged(v.id);
      toast.success(`CT-e ${v.cte_number} registrado.`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`/contracts/${id}/cancel`, { reason }),
    onSuccess: (_r, v) => {
      setCancelOpen(false);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["contracts"] });
      void queryClient.invalidateQueries({ queryKey: ["tracking"] });
      onChanged(v.id);
      toast.success("Contratação cancelada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const download = async () => {
    if (!contract) return;
    setDownloading(true);
    try {
      await downloadFromApi(
        `/contracts/${contract.id}/pdf`,
        `solicitacao-coleta-${contract.document_number || contract.id.slice(0, 8)}.pdf`,
      );
    } catch {
      toast.error("Não foi possível gerar o PDF.");
    } finally {
      setDownloading(false);
    }
  };

  const stage = contract ? deliveryStage(contract.status) : null;

  return (
    <>
      <DetailPanel
        open={!!current}
        onOpenChange={(o) => {
          if (!o) {
            onClose();
            setCteInput("");
          }
        }}
        title={contract ? `NF ${contract.nf_number}` : ""}
        badge={contract && <StatusBadge status={contract.status} />}
        description={contract && `${contract.carrier_name} · ${contract.document_number}`}
        footer={
          contract && (
            <>
              {isCancellable(contract.status) && (
                <Button
                  variant="ghost"
                  className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setCancelOpen(true)}
                >
                  <XCircle /> Cancelar
                </Button>
              )}
              <Button variant="outline" onClick={download} disabled={downloading}>
                {downloading ? <Loader2 className="animate-spin" /> : <FileDown />}
                Solicitação de coleta
              </Button>
            </>
          )
        }
      >
        {contract && (
          <div className="space-y-6">
            {stage !== null && <FlowStepper steps={DELIVERY_STEPS} current={stage} />}

            <RouteMap
              origin={contract.origin_city}
              destination={contract.destination_city}
              progress={stage === null ? 0 : Math.min(1, stage / DELIVERY_STEPS.length)}
              className="h-40"
            />

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <DetailRow label="Valor">
                <span className="num font-semibold">{fmtCurr(contract.final_value)}</span>
              </DetailRow>
              <DetailRow label="Prazo">
                {contract.deadline} {contract.deadline === 1 ? "dia" : "dias"}
              </DetailRow>
              <DetailRow label="Contratado em">
                <span className="num">{fmtDate(contract.created_at)}</span>
              </DetailRow>
              <DetailRow label="Transportadora">{contract.carrier_name}</DetailRow>
            </dl>

            <section className="space-y-2">
              <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                CT-e
              </h3>
              {contract.cte_number ? (
                <div className="flex items-center gap-2 rounded-md border bg-surface-sunken px-3 py-2.5">
                  <Barcode className="h-4 w-4 text-primary" />
                  <span className="num text-sm font-medium">{contract.cte_number}</span>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (cteInput.trim())
                      cteMutation.mutate({ id: contract.id, cte_number: cteInput.trim() });
                  }}
                  className="flex items-end gap-2"
                >
                  <Field
                    label="Número do CT-e"
                    hint="Informado pela transportadora após a coleta."
                    className="flex-1"
                  >
                    <Input
                      value={cteInput}
                      onChange={(e) => setCteInput(e.target.value)}
                      autoComplete="off"
                    />
                  </Field>
                  <Button
                    type="submit"
                    className="mb-[22px]"
                    disabled={cteMutation.isPending || !cteInput.trim()}
                  >
                    {cteMutation.isPending && <Loader2 className="animate-spin" />}
                    Registrar
                  </Button>
                </form>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Rastreio
                </h3>
                <Link
                  to="/rastreamento"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Abrir no rastreamento <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              {tracking.isLoading ? (
                <div className="h-24 skeleton-shimmer rounded-lg" />
              ) : (
                <TrackingTimeline events={cargo?.events ?? []} />
              )}
            </section>
          </div>
        )}
      </DetailPanel>

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (contract && reason.trim())
                cancelMutation.mutate({ id: contract.id, reason: reason.trim() });
            }}
            className="space-y-4"
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Cancelar o frete da NF {contract?.nf_number}?</AlertDialogTitle>
              <AlertDialogDescription>
                A transportadora {contract?.carrier_name} deixa de ter este frete. Não dá para
                desfazer.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Field label="Motivo" required hint="Fica registrado na auditoria.">
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                autoFocus
              />
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Manter contratação</AlertDialogCancel>
              <Button
                type="submit"
                variant="destructive"
                disabled={!reason.trim() || cancelMutation.isPending}
              >
                {cancelMutation.isPending && <Loader2 className="animate-spin" />}
                Cancelar frete
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
