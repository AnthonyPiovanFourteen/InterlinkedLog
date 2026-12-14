import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Loader2,
  MapPin,
  Plus,
  SearchX,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { Field } from "@/shared/components/molecules/Field";
import { FlowStepper } from "@/shared/components/molecules/FlowStepper";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DetailPanel } from "@/shared/components/organisms/DetailPanel";
import { RouteMap } from "@/shared/components/organisms/RouteMap";
import { TrackingTimeline } from "@/shared/components/organisms/TrackingTimeline";
import { PREDEFINED_EVENTS, type TrackedCargo } from "@/features/rastreamento/types";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { downloadFromApi } from "@/lib/download";
import {
  DELIVERY_STEPS,
  computeDelivery,
  deliveryStage,
  eventKind,
  fmtEventWhen,
  sortEvents,
} from "@/lib/tracking";
import { duration, ease } from "@/shared/motion";
import { isLate } from "@/lib/attention";
import { localDateISO } from "@/lib/invoices";

type Filter = "all" | "andamento" | "atrasadas" | "entregue" | "ocorrencia";

const FILTERS: Filter[] = ["all", "andamento", "atrasadas", "entregue", "ocorrencia"];

const hasIncident = (c: TrackedCargo) => c.events.some((e) => eventKind(e.title) === "incident");

const matches = (c: TrackedCargo, f: Filter) =>
  f === "all" ||
  (f === "entregue" && c.status === "Entregue") ||
  (f === "andamento" && c.status !== "Entregue" && c.status !== "Cancelado") ||
  (f === "ocorrencia" && hasIncident(c)) ||
  (f === "atrasadas" && isLate(c));

export const Route = createFileRoute("/rastreamento")({
  head: () => ({ meta: [{ title: "Rastreamento · InterlinkedLog" }] }),
  component: RastreamentoPage,
  validateSearch: (s: Record<string, unknown>): { filtro?: Filter } =>
    FILTERS.includes(s.filtro as Filter) ? { filtro: s.filtro as Filter } : {},
});

function RastreamentoPage() {
  const { isAdmin } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const initial = Route.useSearch();
  const [filter, setFilter] = useState<Filter>(initial.filtro ?? "andamento");

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["tracking"],
    queryFn: () => api.get<{ data: TrackedCargo[] }>("/tracking").then((r) => r.data),
  });

  const all = data ?? [];
  const selected = all.find((c) => c.contract_id === selectedId) ?? null;
  const count = (f: Filter) => all.filter((c) => matches(c, f)).length;

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (c) =>
        matches(c, filter) &&
        (!q ||
          c.nf_number.toLowerCase().includes(q) ||
          c.carrier_name.toLowerCase().includes(q) ||
          c.destination_city.toLowerCase().includes(q)),
    );
  }, [all, filter, search]);

  const importCsvMutation = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api
        .post<{
          data: { imported: number; skipped: number; errors: { line: number; message: string }[] };
        }>("/tracking/import", fd)
        .then((r) => r.data);
    },
    onSuccess: (result) => {
      toast.success(`${result.imported} evento(s) importado(s); ${result.skipped} já existia(m).`);
      if (result.errors.length > 0) {
        toast.warning(`${result.errors.length} linha(s) com erro`, {
          description: `Linha ${result.errors[0].line}: ${result.errors[0].message}`,
        });
      }
      void refetch();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const downloadCsvTemplate = () => {
    const csv =
      "contract_id,document_number,nf_number,cte_number,title,date,time,observation,external_id\n" +
      ",,000123,,Entregue,2026-12-13,10:30,Recebido,\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-rastreio.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = search !== "" || filter !== "all";

  return (
    <div>
      <PageHeader
        title="Rastreamento"
        subtitle="Onde está cada carga, o que aconteceu por último e se o prazo está sendo cumprido."
        actions={
          isAdmin ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={downloadCsvTemplate}>
                <Download /> Modelo CSV
              </Button>
              <Button asChild variant="outline" size="sm">
                <label className="cursor-pointer">
                  {importCsvMutation.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                  {importCsvMutation.isPending ? "Importando…" : "Importar CSV"}
                  <input
                    type="file"
                    className="hidden"
                    accept=".csv,text/csv"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) importCsvMutation.mutate(file);
                      event.target.value = "";
                    }}
                  />
                </label>
              </Button>
            </>
          ) : undefined
        }
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar NF, transportadora ou cidade"
            />
            <FilterChips
              label="Filtrar cargas"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "andamento", label: "Em andamento", count: count("andamento") },
                { value: "atrasadas", label: "Atrasadas", count: count("atrasadas") },
                { value: "ocorrencia", label: "Com ocorrência", count: count("ocorrencia") },
                { value: "entregue", label: "Entregues", count: count("entregue") },
                { value: "all", label: "Todas", count: all.length },
              ]}
            />
          </>
        }
      />

      {isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[148px] rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="border-border/70 shadow-none">
          {filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhuma carga com esses filtros"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Ver todas
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={MapPin}
              title="Nenhuma carga em rastreamento"
              description="Cada frete contratado aparece aqui, com os eventos da transportadora."
            />
          )}
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((c) => (
            <li key={c.contract_id}>
              <CargoCard cargo={c} onOpen={() => setSelectedId(c.contract_id)} />
            </li>
          ))}
        </ul>
      )}

      <CargoPanel
        cargo={selected}
        onClose={() => setSelectedId(null)}
        onChanged={() => void refetch()}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ cartão */

function CargoCard({ cargo, onOpen }: { cargo: TrackedCargo; onOpen: () => void }) {
  const stage = deliveryStage(cargo.status);
  const lastEvent = sortEvents(cargo.events).at(-1);
  const delivery = computeDelivery(cargo.events, cargo.deadline);
  const incident = hasIncident(cargo) && cargo.status !== "Entregue";

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group flex h-full w-full flex-col gap-3 rounded-lg border bg-card p-4 text-left transition-[border-color,box-shadow] duration-(--dur-base) hover:border-primary/40 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring",
        incident ? "border-destructive/30" : "border-border/70",
      )}
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">NF {cargo.nf_number}</p>
          <p className="truncate text-xs text-muted-foreground">{cargo.carrier_name}</p>
        </div>
        <StatusBadge status={cargo.status} />
      </div>

      <p className="flex items-center gap-1.5 text-sm">
        <span className="truncate">{cargo.origin_city}</span>
        <span className="text-muted-foreground">→</span>
        <span className="truncate font-medium">{cargo.destination_city}</span>
      </p>

      {/* Progresso em 4 elos, os mesmos do fluxo de entrega. */}
      {stage !== null && (
        <div
          className="flex gap-1"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={DELIVERY_STEPS.length}
          aria-valuenow={stage}
          aria-label="Progresso da entrega"
        >
          {DELIVERY_STEPS.map((s, i) => (
            <span
              key={s.id}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-(--dur-slow)",
                i < stage ? "bg-primary" : i === stage ? "bg-primary/35" : "bg-border",
              )}
            />
          ))}
        </div>
      )}

      <div className="mt-auto flex w-full items-center justify-between gap-2 border-t pt-2.5 text-xs">
        {lastEvent ? (
          <span
            className={cn(
              "flex min-w-0 items-center gap-1.5",
              eventKind(lastEvent.title) === "incident"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {eventKind(lastEvent.title) === "incident" && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">
              <span className="font-medium text-foreground">{lastEvent.title}</span> ·{" "}
              <span className="num">{fmtEventWhen(lastEvent.date, lastEvent.time)}</span>
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">Sem eventos ainda</span>
        )}
        {delivery ? (
          <span
            className={cn(
              "num inline-flex shrink-0 items-center gap-1 font-medium",
              delivery.onTime ? "text-success" : "text-destructive",
            )}
          >
            {delivery.onTime ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            {delivery.days}/{delivery.deadline}d
          </span>
        ) : (
          <span className="num shrink-0 text-muted-foreground">prazo {cargo.deadline}d</span>
        )}
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ painel */

function CargoPanel({
  cargo: current,
  onClose,
  onChanged,
}: {
  cargo: TrackedCargo | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const last = useRef(current);
  if (current) last.current = current;
  const cargo = current ?? last.current;
  const [adding, setAdding] = useState(false);

  const podMutation = useMutation({
    mutationFn: (file: File) => {
      if (!cargo) throw new Error("Carga não selecionada");
      const fd = new FormData();
      fd.append("file", file);
      return api.post(`/tracking/${cargo.contract_id}/pod`, fd);
    },
    onSuccess: () => {
      onChanged();
      toast.success("Comprovante de entrega anexado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const downloadPod = async () => {
    if (!cargo) return;
    try {
      await downloadFromApi(`/tracking/${cargo.contract_id}/pod`, cargo.pod_name ?? "comprovante");
    } catch {
      toast.error("Erro ao baixar o comprovante.");
    }
  };

  const stage = cargo ? deliveryStage(cargo.status) : null;
  const delivery = cargo ? computeDelivery(cargo.events, cargo.deadline) : null;

  return (
    <DetailPanel
      open={!!current}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          setAdding(false);
        }
      }}
      title={cargo ? `NF ${cargo.nf_number}` : ""}
      badge={cargo && <StatusBadge status={cargo.status} />}
      description={
        cargo && `${cargo.carrier_name} · ${cargo.origin_city} → ${cargo.destination_city}`
      }
    >
      {cargo && (
        <div className="space-y-6">
          {stage !== null && <FlowStepper steps={DELIVERY_STEPS} current={stage} />}

          <div
            className={cn(
              "rounded-md border px-3 py-2.5 text-sm",
              !delivery
                ? "bg-surface-sunken"
                : delivery.onTime
                  ? "border-success/30 bg-success/5"
                  : "border-destructive/30 bg-destructive/5",
            )}
          >
            {!delivery ? (
              <p className="text-muted-foreground">
                Prazo contratado:{" "}
                <span className="font-medium text-foreground">{cargo.deadline} dias</span> — contado
                a partir da coleta.
              </p>
            ) : delivery.onTime ? (
              <p className="flex items-center gap-1.5 font-medium text-success">
                <CheckCircle2 className="h-4 w-4" /> Entregue no prazo: {delivery.days} de{" "}
                {delivery.deadline} dias.
              </p>
            ) : (
              <p className="flex items-center gap-1.5 font-medium text-destructive">
                <AlertTriangle className="h-4 w-4" /> Atraso de {delivery.days - delivery.deadline}{" "}
                dia(s): entregue em {delivery.days}, prometido {delivery.deadline}.
              </p>
            )}
          </div>

          <RouteMap
            origin={cargo.origin_city}
            destination={cargo.destination_city}
            progress={stage === null ? 0 : Math.min(1, stage / DELIVERY_STEPS.length)}
            className="h-40"
          />

          <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileCheck2
                className={cn(
                  "h-4 w-4 shrink-0",
                  cargo.has_pod ? "text-success" : "text-muted-foreground",
                )}
              />
              <div className="min-w-0">
                <p className="text-sm font-medium">Comprovante de entrega</p>
                <p className="truncate text-xs text-muted-foreground">
                  {cargo.has_pod ? (cargo.pod_name ?? "Anexado") : "Nenhum comprovante anexado."}
                </p>
              </div>
            </div>
            {cargo.has_pod ? (
              <Button size="sm" variant="outline" onClick={downloadPod}>
                <Download /> Baixar
              </Button>
            ) : (
              <Button asChild size="sm" variant="outline">
                <label className="cursor-pointer">
                  {podMutation.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                  {podMutation.isPending ? "Enviando…" : "Anexar"}
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) podMutation.mutate(file);
                      event.target.value = "";
                    }}
                  />
                </label>
              </Button>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Linha do tempo
              </h3>
              {!adding && (
                <Button size="sm" variant="ghost" className="h-7" onClick={() => setAdding(true)}>
                  <Plus /> Registrar evento
                </Button>
              )}
            </div>
            <AnimatePresence initial={false}>
              {adding && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: duration.base, ease: ease.out }}
                  className="overflow-hidden"
                >
                  <AddEventForm
                    contractId={cargo.contract_id}
                    onCancel={() => setAdding(false)}
                    onAdded={() => {
                      setAdding(false);
                      onChanged();
                      void queryClient.invalidateQueries({ queryKey: ["contracts"] });
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
            <TrackingTimeline events={cargo.events} />
          </section>
        </div>
      )}
    </DetailPanel>
  );
}

function AddEventForm({
  contractId,
  onAdded,
  onCancel,
}: {
  contractId: string;
  onAdded: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [obs, setObs] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      api.post(`/tracking/${contractId}/events`, {
        title: title.trim(),
        // Data e hora locais: toISOString() daria o dia seguinte depois das 21h.
        date: localDateISO(),
        time: new Date().toTimeString().slice(0, 5),
        observation: obs,
      }),
    onSuccess: () => {
      toast.success(`Evento “${title.trim()}” registrado.`);
      onAdded();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) mutation.mutate();
      }}
      className="space-y-3 rounded-lg border bg-surface-sunken p-3"
    >
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Eventos comuns">
        {PREDEFINED_EVENTS.map((ev) => (
          <button
            key={ev}
            type="button"
            onClick={() => setTitle(ev)}
            aria-pressed={title === ev}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition-colors duration-(--dur-fast) focus-visible:ring-2 focus-visible:ring-ring",
              title === ev
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-background hover:border-primary/40",
              ev === "Ocorrência" && title !== ev && "text-destructive",
            )}
          >
            {ev}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Evento" required>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Escolha acima ou digite"
          />
        </Field>
        <Field label="Observação">
          <Input value={obs} onChange={(e) => setObs(e.target.value)} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={!title.trim() || mutation.isPending}>
          {mutation.isPending && <Loader2 className="animate-spin" />}
          Registrar agora
        </Button>
      </div>
    </form>
  );
}
