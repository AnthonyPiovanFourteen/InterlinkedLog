import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Link2, Plus, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";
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

function fmtDateTime(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function DocumentosPage() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [type, setType] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadType, setUploadType] = useState("NFE");
  const [uploadContract, setUploadContract] = useState("none");
  const [file, setFile] = useState<File | null>(null);
  const [linkContract, setLinkContract] = useState("none");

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
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts"],
    queryFn: () => api.get<{ data: ContractItem[] }>("/contracts").then((r) => r.data),
  });

  const detailQuery = useQuery({
    queryKey: ["fiscal-document", selectedId],
    queryFn: () => {
      if (!selectedId) throw new Error("Documento não selecionado");
      return api
        .get<{ data: FiscalDocument }>(`/fiscal-documents/${selectedId}`)
        .then((r) => r.data);
    },
    enabled: !!selectedId,
  });

  const fiscalDocument = detailQuery.data;
  const contracts = useMemo(() => contractsQuery.data ?? [], [contractsQuery.data]);
  const contractsById = useMemo(
    () => new Map(contracts.map((contract) => [contract.id, contract])),
    [contracts],
  );

  useEffect(() => {
    setLinkContract(fiscalDocument?.contract_id ?? "none");
  }, [fiscalDocument?.id, fiscalDocument?.contract_id]);

  const refresh = (id?: string) => {
    queryClient.invalidateQueries({ queryKey: ["fiscal-documents"] });
    if (id) queryClient.invalidateQueries({ queryKey: ["fiscal-document", id] });
  };

  const uploadMutation = useMutation({
    mutationFn: ({
      docType,
      selectedFile,
      contractId,
    }: {
      docType: string;
      selectedFile: File;
      contractId: string;
    }) => {
      const data = new FormData();
      data.append("type", docType);
      data.append("file", selectedFile);
      if (contractId && contractId !== "none") data.append("contract_id", contractId);
      return api.post<{ data: FiscalDocument }>("/fiscal-documents", data);
    },
    onSuccess: (res) => {
      setUploadOpen(false);
      setFile(null);
      setUploadContract("none");
      refresh(res.data?.id);
      if (res.data?.id) setSelectedId(res.data.id);
      toast.success("XML importado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const linkMutation = useMutation({
    mutationFn: ({ id, contractId }: { id: string; contractId: string }) =>
      api.patch(`/fiscal-documents/${id}/contract`, {
        contract_id: contractId === "none" ? null : contractId,
      }),
    onSuccess: (_data, vars) => {
      refresh(vars.id);
      toast.success("Documento vinculado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const downloadXml = async (current: FiscalDocument) => {
    const token = localStorage.getItem("token");
    const res = await fetch(`/api/v1/fiscal-documents/${current.id}/xml`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      toast.error("Erro ao baixar o XML.");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      current.xml_name ?? `${current.type.toLowerCase()}-${current.number ?? current.id}.xml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submitUpload = (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      toast.error("Selecione o XML.");
      return;
    }
    uploadMutation.mutate({ docType: uploadType, selectedFile: file, contractId: uploadContract });
  };

  const list = documentsQuery.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Documentos fiscais"
        subtitle="NF-e e CT-e recebidos, armazenados e vinculados às contratações."
        actions={
          isAdmin ? (
            <Button onClick={() => setUploadOpen(true)}>
              <Plus className="mr-1 h-4 w-4" /> Importar XML
            </Button>
          ) : undefined
        }
      />

      <Card className="border-border/70 shadow-none">
        <CardContent className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por chave, número ou emitente"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-9 w-80 pl-8"
            />
          </div>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="h-9 w-40">
              <SelectValue placeholder="Tipo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="NFE">NF-e</SelectItem>
              <SelectItem value="CTE">CT-e</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Tipo</TableHead>
                <TableHead>Número</TableHead>
                <TableHead>Chave de acesso</TableHead>
                <TableHead>Emitente</TableHead>
                <TableHead>Emissão</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Contrato</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documentsQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    Carregando...
                  </TableCell>
                </TableRow>
              ) : list.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    Nenhum documento fiscal encontrado.
                  </TableCell>
                </TableRow>
              ) : (
                list.map((item) => {
                  const contract = item.contract_id ? contractsById.get(item.contract_id) : null;
                  return (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer"
                      onClick={() => setSelectedId(item.id)}
                    >
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {fiscalTypeLabel(item.type)}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium">
                        {item.number ?? "—"}
                        {item.series ? (
                          <span className="ml-1 text-xs text-muted-foreground">
                            / {item.series}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {shortAccessKey(item.access_key)}
                      </TableCell>
                      <TableCell>{item.issuer_name ?? "—"}</TableCell>
                      <TableCell>{fmtDateTime(item.issued_at)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.total_value !== null ? fmtCurr(item.total_value) : "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                      <TableCell className="text-xs">
                        {contract ? `NF ${contract.nf_number}` : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Sheet open={uploadOpen} onOpenChange={setUploadOpen}>
        <SheetContent className="w-full sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Importar XML fiscal</SheetTitle>
            <SheetDescription>
              O arquivo precisa estar autorizado/protocolado pela SEFAZ. O sistema não emite
              documentos.
            </SheetDescription>
          </SheetHeader>
          <form onSubmit={submitUpload} className="space-y-4 px-4 pb-8">
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select value={uploadType} onValueChange={setUploadType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NFE">NF-e</SelectItem>
                  <SelectItem value="CTE">CT-e</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Arquivo XML</Label>
              <Input
                type="file"
                accept=".xml"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Contrato (opcional)</Label>
              <Select value={uploadContract} onValueChange={setUploadContract}>
                <SelectTrigger>
                  <SelectValue placeholder="Sem vínculo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem vínculo</SelectItem>
                  {contracts.map((contract) => (
                    <SelectItem key={contract.id} value={contract.id}>
                      NF {contract.nf_number} · {contract.carrier_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={uploadMutation.isPending}>
                <Upload className="mr-1 h-4 w-4" />
                {uploadMutation.isPending ? "Importando..." : "Importar"}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <Sheet open={!!selectedId} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
          {detailQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">Carregando...</div>
          ) : !fiscalDocument ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Documento não encontrado.
            </div>
          ) : (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2">
                  {fiscalTypeLabel(fiscalDocument.type)} {fiscalDocument.number ?? ""}
                  {fiscalDocument.series ? (
                    <span className="text-sm text-muted-foreground">/ {fiscalDocument.series}</span>
                  ) : null}
                  <StatusBadge status={fiscalDocument.status} />
                </SheetTitle>
                <SheetDescription>
                  {fiscalStatusLabel(fiscalDocument.status)} · emitido em{" "}
                  {fmtDateTime(fiscalDocument.issued_at)}
                </SheetDescription>
              </SheetHeader>

              <div className="space-y-5 px-4 pb-8">
                <div className="rounded-md border border-border p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Chave de acesso
                  </div>
                  <div className="break-all font-mono text-sm">{fiscalDocument.access_key}</div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <Detail label="Emitente" value={fiscalDocument.issuer_name ?? "—"} />
                  <Detail label="CNPJ emitente" value={fiscalDocument.issuer_cnpj ?? "—"} />
                  <Detail label="Destinatário" value={fiscalDocument.recipient_name ?? "—"} />
                  <Detail
                    label="Valor total"
                    value={
                      fiscalDocument.total_value !== null
                        ? fmtCurr(fiscalDocument.total_value)
                        : "—"
                    }
                  />
                  <Detail
                    label="Peso"
                    value={fiscalDocument.weight !== null ? `${fiscalDocument.weight} kg` : "—"}
                  />
                  <Detail
                    label="Itens / NFs"
                    value={
                      fiscalDocument.item_count !== null ? String(fiscalDocument.item_count) : "—"
                    }
                  />
                </div>

                {fiscalDocument.nfe_keys.length > 0 ? (
                  <section>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      NF-e vinculadas ao CT-e
                    </h4>
                    <div className="space-y-1">
                      {fiscalDocument.nfe_keys.map((key) => (
                        <div
                          key={key}
                          className="break-all rounded-md bg-muted/40 px-3 py-2 font-mono text-xs"
                        >
                          {key}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                <Separator />

                <section className="space-y-2">
                  <h4 className="text-sm font-semibold">Contrato vinculado</h4>
                  {isAdmin ? (
                    <div className="flex flex-wrap gap-2">
                      <Select value={linkContract} onValueChange={setLinkContract}>
                        <SelectTrigger className="w-80">
                          <SelectValue placeholder="Sem vínculo" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sem vínculo</SelectItem>
                          {contracts.map((contract) => (
                            <SelectItem key={contract.id} value={contract.id}>
                              NF {contract.nf_number} · {contract.carrier_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        onClick={() =>
                          linkMutation.mutate({ id: fiscalDocument.id, contractId: linkContract })
                        }
                        disabled={linkMutation.isPending}
                      >
                        <Link2 className="mr-1 h-4 w-4" /> Vincular
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {fiscalDocument.contract_id
                        ? `NF ${contractsById.get(fiscalDocument.contract_id)?.nf_number ?? fiscalDocument.contract_id}`
                        : "Sem vínculo"}
                    </p>
                  )}
                </section>

                {fiscalDocument.has_xml ? (
                  <Button variant="outline" onClick={() => downloadXml(fiscalDocument)}>
                    <Download className="mr-1 h-4 w-4" /> Baixar XML
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}
