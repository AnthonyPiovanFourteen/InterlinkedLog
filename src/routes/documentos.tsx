import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp, Files, Link2, Loader2, SearchX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { CopyButton } from "@/shared/components/atoms/CopyButton";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { DetailPanel, DetailRow } from "@/shared/components/organisms/DetailPanel";
import { ImportPanel } from "@/features/documentos/ImportPanel";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";
import { downloadFromApi } from "@/lib/download";
import { fiscalStatusLabel, fiscalTypeLabel, shortAccessKey } from "@/lib/fiscal";

export const Route = createFileRoute("/documentos")({
  head: () => ({ meta: [{ title: "Documentos fiscais · InterlinkedLog" }] }),
  component: DocumentosPage,
});

interface FiscalDocument {
  id: string;
  type: string;
  access_key: string;
  series: string | null;
  number: string | null;
  issued_at: string | null;
  status: string;
  issuer_cnpj: string | null;
  issuer_name: string | null;
  recipient_cnpj: string | null;
  recipient_name: string | null;
  total_value: number | null;
  weight: number | null;
  volume: number | null;
  item_count: number | null;
  nfe_keys: string[];
  contract_id: string | null;
  has_xml: boolean;
  xml_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface ContractItem {
  id: string;
  nf_number: string;
  carrier_name: string;
  final_value: number;
  document_number?: string;
}

type TypeFilter = "all" | "NFE" | "CTE";

function fmtDateTime(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Chave de 44 dígitos em blocos de 4, como no DANFE: fácil de conferir de olho. */
const groupKey = (key: string) => key.replace(/(\d{4})(?=\d)/g, "$1 ");

function DocumentosPage() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [type, setType] = useState<TypeFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [touchedId, setTouchedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const documentsQuery = useQuery({
    queryKey: ["fiscal-documents", type, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (type !== "all") params.set("type", type);
      if (search) params.set("search", search);
      const qs = params.toString();
      return api
        .get<{ data: FiscalDocument[] }>(`/fiscal-documents${qs ? `?${qs}` : ""}`)
        .then((r) => r.data);
    },
    placeholderData: keepPreviousData,
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts"],
    queryFn: () => api.get<{ data: ContractItem[] }>("/contracts").then((r) => r.data),
  });

  const contracts = useMemo(() => contractsQuery.data ?? [], [contractsQuery.data]);
  const contractsById = useMemo(() => new Map(contracts.map((c) => [c.id, c])), [contracts]);

  const columns: Column<FiscalDocument>[] = [
    {
      id: "tipo",
      header: "Tipo",
      cell: (d) => (
        <span className="inline-flex rounded-md border bg-surface-sunken px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground">
          {fiscalTypeLabel(d.type)}
        </span>
      ),
      sortValue: (d) => d.type,
      mobile: "trailing",
      className: "w-20",
    },
    {
      id: "numero",
      header: "Número",
      cell: (d) => (
        <span className="font-medium">
          {d.number ?? "—"}
          {d.series && <span className="ml-1 text-xs text-muted-foreground">/ {d.series}</span>}
        </span>
      ),
      sortValue: (d) => Number(d.number) || d.number,
      mobile: "title",
    },
    {
      id: "chave",
      header: "Chave",
      cell: (d) => (
        <span className="font-mono text-xs text-muted-foreground">
          {shortAccessKey(d.access_key)}
        </span>
      ),
      mobile: "hidden",
    },
    {
      id: "emitente",
      header: "Emitente",
      cell: (d) => <span className="block max-w-[220px] truncate">{d.issuer_name ?? "—"}</span>,
      sortValue: (d) => d.issuer_name,
    },
    {
      id: "emissao",
      header: "Emissão",
      cell: (d) => <span className="num text-muted-foreground">{fmtDateTime(d.issued_at)}</span>,
      sortValue: (d) => d.issued_at,
    },
    {
      id: "valor",
      header: "Valor",
      align: "right",
      cell: (d) => (d.total_value !== null ? fmtCurr(d.total_value) : "—"),
      sortValue: (d) => d.total_value,
    },
    {
      id: "status",
      header: "Status",
      cell: (d) => <StatusBadge status={d.status} />,
      sortValue: (d) => d.status,
      mobile: "hidden",
    },
    {
      id: "contrato",
      header: "Contratação",
      cell: (d) => {
        const c = d.contract_id ? contractsById.get(d.contract_id) : null;
        return c ? (
          <span className="inline-flex items-center gap-1 text-xs">
            <Link2 className="h-3 w-3 text-primary" /> NF {c.nf_number}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Sem vínculo</span>
        );
      },
      sortValue: (d) => (d.contract_id ? 0 : 1),
    },
  ];

  const filtered = type !== "all" || search !== "";

  return (
    <div>
      <PageHeader
        title="Documentos fiscais"
        subtitle="NF-e e CT-e recebidos, guardados e ligados às contratações."
        actions={
          isAdmin ? (
            <Button onClick={() => setImportOpen(true)}>
              <FileUp /> Importar XML
            </Button>
          ) : undefined
        }
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              debounceMs={250}
              placeholder="Buscar chave, número ou emitente"
            />
            <FilterChips
              label="Filtrar por tipo"
              value={type}
              onChange={setType}
              options={[
                { value: "all", label: "Todos" },
                { value: "NFE", label: "NF-e" },
                { value: "CTE", label: "CT-e" },
              ]}
            />
          </>
        }
      />

      <DataTable
        data={documentsQuery.data}
        columns={columns}
        rowKey={(d) => d.id}
        loading={documentsQuery.isLoading}
        caption="Documentos fiscais"
        initialSort={{ id: "emissao", dir: "desc" }}
        highlightKey={touchedId}
        onRowClick={(d) => setSelectedId(d.id)}
        rowActionLabel={(d) => `Abrir ${fiscalTypeLabel(d.type)} ${d.number ?? ""}`}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhum documento com esses filtros"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setType("all");
                    setSearch("");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Files}
              title="Nenhum documento fiscal ainda"
              description="Importe os XMLs de NF-e e CT-e para guardar e ligar às contratações."
              action={
                isAdmin && (
                  <Button size="sm" onClick={() => setImportOpen(true)}>
                    <FileUp /> Importar XML
                  </Button>
                )
              }
            />
          )
        }
      />

      {isAdmin && (
        <ImportPanel
          open={importOpen}
          onOpenChange={setImportOpen}
          contracts={contracts}
          onImported={(id) => {
            void queryClient.invalidateQueries({ queryKey: ["fiscal-documents"] });
            if (id) setTouchedId(id);
          }}
        />
      )}

      <DocumentPanel
        id={selectedId}
        isAdmin={isAdmin}
        contracts={contracts}
        onClose={() => setSelectedId(null)}
        onChanged={setTouchedId}
      />
    </div>
  );
}

function DocumentPanel({
  id,
  isAdmin,
  contracts,
  onClose,
  onChanged,
}: {
  id: string | null;
  isAdmin: boolean;
  contracts: ContractItem[];
  onClose: () => void;
  onChanged: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const lastId = useRef(id);
  if (id) lastId.current = id;
  const shownId = id ?? lastId.current;
  const [linkContract, setLinkContract] = useState("none");

  const detail = useQuery({
    queryKey: ["fiscal-document", shownId],
    queryFn: () =>
      api.get<{ data: FiscalDocument }>(`/fiscal-documents/${shownId}`).then((r) => r.data),
    enabled: !!shownId,
  });
  const doc = detail.data;

  useEffect(() => {
    setLinkContract(doc?.contract_id ?? "none");
  }, [doc?.id, doc?.contract_id]);

  const link = useMutation({
    mutationFn: ({ docId, contractId }: { docId: string; contractId: string }) =>
      api.patch(`/fiscal-documents/${docId}/contract`, {
        contract_id: contractId === "none" ? null : contractId,
      }),
    onSuccess: (_d, v) => {
      void queryClient.invalidateQueries({ queryKey: ["fiscal-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["fiscal-document", v.docId] });
      onChanged(v.docId);
      toast.success(v.contractId === "none" ? "Vínculo removido." : "Documento vinculado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const linked = doc?.contract_id ? contracts.find((c) => c.id === doc.contract_id) : null;

  return (
    <DetailPanel
      open={!!id}
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={
        doc
          ? `${fiscalTypeLabel(doc.type)} ${doc.number ?? ""}${doc.series ? ` / ${doc.series}` : ""}`
          : "Documento"
      }
      badge={doc && <StatusBadge status={doc.status} />}
      description={
        doc && `${fiscalStatusLabel(doc.status)} · emitido em ${fmtDateTime(doc.issued_at)}`
      }
      footer={
        doc?.has_xml && (
          <Button
            variant="outline"
            onClick={() =>
              downloadFromApi(
                `/fiscal-documents/${doc.id}/xml`,
                doc.xml_name ?? `${doc.type.toLowerCase()}-${doc.number ?? doc.id}.xml`,
              ).catch(() => toast.error("Erro ao baixar o XML."))
            }
          >
            <Download /> Baixar XML
          </Button>
        )
      }
    >
      {detail.isLoading || !doc ? (
        <div className="space-y-4">
          <Skeleton className="h-16" />
          <Skeleton className="h-32" />
        </div>
      ) : (
        <div className="space-y-6">
          <section className="rounded-lg border bg-surface-sunken/60 p-3">
            <div className="flex items-center justify-between">
              <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Chave de acesso
              </p>
              <CopyButton value={doc.access_key} label="Copiar chave" />
            </div>
            <p className="num mt-1 break-all font-mono text-sm leading-relaxed">
              {groupKey(doc.access_key)}
            </p>
          </section>

          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <DetailRow label="Emitente">{doc.issuer_name ?? "—"}</DetailRow>
            <DetailRow label="CNPJ emitente">
              <span className="num">{doc.issuer_cnpj ?? "—"}</span>
            </DetailRow>
            <DetailRow label="Destinatário">{doc.recipient_name ?? "—"}</DetailRow>
            <DetailRow label="Valor total">
              <span className="num font-medium">
                {doc.total_value !== null ? fmtCurr(doc.total_value) : "—"}
              </span>
            </DetailRow>
            <DetailRow label="Peso">
              <span className="num">{doc.weight !== null ? `${doc.weight} kg` : "—"}</span>
            </DetailRow>
            <DetailRow label="Itens / NFs">
              <span className="num">{doc.item_count ?? "—"}</span>
            </DetailRow>
          </dl>

          {doc.nfe_keys.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                NF-e transportadas por este CT-e
              </h3>
              <ul className="space-y-1">
                {doc.nfe_keys.map((key) => (
                  <li
                    key={key}
                    className="flex items-center gap-2 rounded-md bg-surface-sunken px-3 py-1.5"
                  >
                    <span className="min-w-0 flex-1 break-all font-mono text-xs">
                      {groupKey(key)}
                    </span>
                    <CopyButton value={key} label="Copiar chave" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
              Contratação vinculada
            </h3>
            {isAdmin ? (
              <div className="flex flex-wrap items-center gap-2">
                <Select value={linkContract} onValueChange={setLinkContract}>
                  <SelectTrigger className="w-full sm:w-80" aria-label="Contratação">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem vínculo</SelectItem>
                    {contracts.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        NF {c.nf_number} · {c.carrier_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  onClick={() => link.mutate({ docId: doc.id, contractId: linkContract })}
                  disabled={link.isPending || linkContract === (doc.contract_id ?? "none")}
                >
                  {link.isPending ? <Loader2 className="animate-spin" /> : <Link2 />}
                  Salvar vínculo
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {linked ? `NF ${linked.nf_number} · ${linked.carrier_name}` : "Sem vínculo"}
              </p>
            )}
          </section>
        </div>
      )}
    </DetailPanel>
  );
}
