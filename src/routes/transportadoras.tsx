import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useState, type ChangeEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  ChevronDown,
  ChevronRight,
  Eye,
  FileUp,
  Plug,
  PlugZap,
  Trash2,
  Info,
  ExternalLink,
  Search,
  Pencil,
  CircleCheck,
  TriangleAlert,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";

interface CarrierItem {
  id: string;
  name: string;
  /** Razão social. Vazia nos cadastros antigos e no catálogo de integráveis. */
  legal_name: string;
  cnpj: string;
  origin_city: string;
  origin_state: string;
  status: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  /** Gateway que atende esta transportadora, ou null se não há integração. */
  gateway: string | null;
  /** Se este tenant já configurou credencial para ela. */
  integrated: boolean;
}
interface GatewayInfo {
  name: string;
  required_secrets: string[];
  /** O que cada segredo é — vem do adaptador, não do frontend. */
  secret_hints: Record<string, string>;
  /** Documentação oficial da API, quando a transportadora publica. */
  documentation_url: string | null;
}
interface CredentialItem {
  id: string;
  carrier_id: string;
  gateway: string;
  active: boolean;
  configured_secrets: string[];
}
/** Resposta de GET /carriers/lookup: já cadastrada, ou dados da Receita. */
interface CnpjLookup {
  registered: {
    id: string;
    name: string;
    legal_name: string;
    cnpj: string;
    origin_city: string;
    origin_state: string;
    status: string;
  } | null;
  receita: {
    cnpj: string;
    legal_name: string;
    trade_name: string;
    city: string;
    uf: string;
    phone: string;
    email: string;
    situation: string;
  } | null;
  /** Cadastro do catálogo, ainda sem CNPJ, com o mesmo nome da Receita: completar em vez de criar. */
  incomplete?: {
    id: string;
    name: string;
  } | null;
}
interface CarrierForm {
  name: string;
  legal_name: string;
  cnpj: string;
  origin_city: string;
  origin_state: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  status: string;
}
const emptyForm: CarrierForm = {
  name: "",
  legal_name: "",
  cnpj: "",
  origin_city: "",
  origin_state: "",
  contact_name: "",
  contact_phone: "",
  contact_email: "",
  status: "Ativa",
};
interface FreightTableItem {
  id: string;
  carrier_id: string;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
  routes_count?: number;
}

export const Route = createFileRoute("/transportadoras")({
  head: () => ({ meta: [{ title: "Transportadoras · InterlinkedLog" }] }),
  component: TransportadorasPage,
});

/**
 * O que a tabela de frete precisa conter. Descreve o contrato real aceito por
 * POST /freight-tables — origem, rotas com prazo, faixas de peso e taxas.
 */
function FreightTableHelp() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="O que a tabela de frete precisa conter"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <Info className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="right" align="start" className="max-h-[70vh] w-96 overflow-y-auto">
        <div className="space-y-3 text-xs leading-relaxed">
          <div>
            <p className="text-sm font-semibold">Como deve ser a tabela de frete</p>
            <p className="text-muted-foreground mt-1">
              Transportadora sem API cota por tabela. Depois de cadastrá-la aqui, envie a tabela que
              ela negociou com você — é dela que sai o preço.
            </p>
          </div>

          <div>
            <p className="font-medium">1. Identificação e validade</p>
            <p className="text-muted-foreground">
              Nome da tabela, cidade de origem, e o período em que vale (início e fim). Fora desse
              período a tabela não é usada na cotação.
            </p>
          </div>

          <div>
            <p className="font-medium">2. Rotas atendidas</p>
            <p className="text-muted-foreground">
              Cidade e UF de destino, com o prazo em dias. A transportadora só aparece na cotação se
              a rota estiver listada — destino ausente significa &quot;não atende&quot;.
            </p>
          </div>

          <div>
            <p className="font-medium">3. Faixas de peso</p>
            <p className="text-muted-foreground">
              Peso inicial, peso final e o valor do frete. As faixas são degraus contínuos:
            </p>
            <pre className="bg-muted mt-1.5 rounded p-2 font-mono text-[11px] leading-snug">
              {`0 – 30 kg     R$ 145,00
31 – 100 kg   R$ 260,00
101 – 300 kg  R$ 480,00`}
            </pre>
          </div>

          <div>
            <p className="font-medium">4. Taxas</p>
            <p className="text-muted-foreground">
              Cada taxa tem um tipo e um valor — em reais, ou em percentual sobre o valor da
              mercadoria. Os tipos usuais:
            </p>
            <ul className="text-muted-foreground mt-1.5 space-y-0.5">
              <li>
                <span className="text-foreground font-medium">ad_valorem</span> — percentual sobre a
                nota
              </li>
              <li>
                <span className="text-foreground font-medium">gris</span> — gerenciamento de risco
              </li>
              <li>
                <span className="text-foreground font-medium">pedagio</span> — percentual ou valor
                fixo
              </li>
              <li>
                <span className="text-foreground font-medium">despacho</span>,{" "}
                <span className="text-foreground font-medium">tde</span> — valores fixos
              </li>
              <li>
                <span className="text-foreground font-medium">frete_minimo</span> — piso do frete
              </li>
            </ul>
          </div>

          <p className="text-muted-foreground border-t pt-2">
            Há tabelas de exemplo prontas em <code className="text-foreground">examples/</code>, em
            JSON e XLSX, com a estrutura completa.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Sem acento e em minúsculas, para a busca casar "marilia" com "Marília". */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Campos do cadastro, comuns a "Nova" e "Editar". */
function CarrierFields({
  form,
  setForm,
}: {
  form: CarrierForm;
  setForm: (form: CarrierForm) => void;
}) {
  const field = (key: keyof CarrierForm) => ({
    value: form[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Nome fantasia</Label>
          <Input {...field("name")} />
        </div>
        <div className="space-y-1.5">
          <Label>Razão social</Label>
          <Input {...field("legal_name")} />
        </div>
      </div>
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <div className="space-y-1.5">
          <Label>Cidade (matriz)</Label>
          <Input {...field("origin_city")} />
        </div>
        <div className="space-y-1.5">
          <Label>UF</Label>
          <Input {...field("origin_state")} maxLength={2} className="uppercase" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label>Contato</Label>
          <Input {...field("contact_name")} />
        </div>
        <div className="space-y-1.5">
          <Label>Telefone</Label>
          <Input {...field("contact_phone")} />
        </div>
        <div className="space-y-1.5">
          <Label>E-mail</Label>
          <Input {...field("contact_email")} type="email" />
        </div>
      </div>
    </div>
  );
}

function TransportadorasPage() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  // Transportadora cuja credencial está sendo configurada, e os segredos
  // digitados. Os campos vêm do gateway — cada um exige chaves diferentes.
  const [integrating, setIntegrating] = useState<CarrierItem | null>(null);
  const [secrets, setSecrets] = useState<Record<string, string>>({});

  const { data, isLoading } = useQuery({
    queryKey: ["carriers"],
    queryFn: () => api.get<{ data: CarrierItem[] }>("/carriers").then((r) => r.data),
  });

  const { data: gatewaysData } = useQuery({
    queryKey: ["carrier-gateways"],
    queryFn: () =>
      api.get<{ data: GatewayInfo[] }>("/carrier-credentials/gateways").then((r) => r.data),
  });

  const { data: credentialsData } = useQuery({
    queryKey: ["carrier-credentials"],
    queryFn: () => api.get<{ data: CredentialItem[] }>("/carrier-credentials").then((r) => r.data),
  });

  // A explicação de cada campo vem do adaptador, via /carrier-credentials/gateways.
  const gatewayInfo = () => gatewaysData?.find((g) => g.name === integrating?.gateway);
  const hintFor = (key: string) => gatewayInfo()?.secret_hints?.[key] ?? "";

  const saveCredential = useMutation({
    mutationFn: (body: { carrier_id: string; gateway: string; secrets: Record<string, string> }) =>
      api.post("/carrier-credentials", body),
    onSuccess: () => {
      toast.success("Integração configurada");
      queryClient.invalidateQueries({ queryKey: ["carriers"] });
      queryClient.invalidateQueries({ queryKey: ["carrier-credentials"] });
      setIntegrating(null);
      setSecrets({});
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeCredential = useMutation({
    mutationFn: (id: string) => api.delete(`/carrier-credentials/${id}`),
    onSuccess: () => {
      toast.success("Integração removida");
      queryClient.invalidateQueries({ queryKey: ["carriers"] });
      queryClient.invalidateQueries({ queryKey: ["carrier-credentials"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { data: freightTables } = useQuery({
    queryKey: ["freight-tables"],
    queryFn: () => api.get<{ data: FreightTableItem[] }>("/freight-tables").then((r) => r.data),
  });

  // --- Nova transportadora: consulta o CNPJ antes de deixar cadastrar.
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CarrierForm>(emptyForm);
  const [lookup, setLookup] = useState<CnpjLookup | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [tableFile, setTableFile] = useState<File | null>(null);

  const closeCreate = () => {
    setOpen(false);
    setForm(emptyForm);
    setLookup(null);
    setTableFile(null);
  };

  const consultarCnpj = async () => {
    if (!form.cnpj.trim()) return;
    setLookingUp(true);
    try {
      const res = await api.get<{ data: CnpjLookup; message?: string }>(
        `/carriers/lookup?cnpj=${encodeURIComponent(form.cnpj)}`,
      );
      setLookup(res.data);
      if (res.message) toast.warning(res.message);
      const receita = res.data.receita;
      if (receita) {
        setForm((f) => ({
          ...f,
          cnpj: receita.cnpj,
          name: f.name || receita.trade_name,
          legal_name: receita.legal_name,
          origin_city: f.origin_city || receita.city,
          origin_state: f.origin_state || receita.uf,
          contact_phone: f.contact_phone || receita.phone,
          contact_email: f.contact_email || receita.email,
        }));
      } else if (!res.data.registered && !res.message) {
        toast.info("CNPJ não encontrado na Receita — preencha os dados manualmente");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLookingUp(false);
    }
  };

  const createMutation = useMutation({
    mutationFn: async ({ body, file }: { body: CarrierForm; file: File | null }) => {
      const res = await api.post<{ data: { id: string; name: string } }>("/carriers", body);
      if (!file) return { carrier: res.data, table: null, tableError: null };
      // A tabela segue o formato de examples/*.json (o mesmo corpo de
      // POST /freight-tables); o carrier_id é o da transportadora recém-criada.
      try {
        const json = JSON.parse(await file.text());
        delete json._comment;
        delete json._uso;
        const created = await api.post<{ data: { id: string; name: string } }>("/freight-tables", {
          ...json,
          carrier_id: res.data.id,
        });
        await api.patch(`/freight-tables/${created.data.id}`, { status: "Ativa" });
        return { carrier: res.data, table: created.data.name, tableError: null };
      } catch (e) {
        return { carrier: res.data, table: null, tableError: (e as Error).message };
      }
    },
    onSuccess: ({ carrier, table, tableError }) => {
      queryClient.invalidateQueries({ queryKey: ["carriers"] });
      queryClient.invalidateQueries({ queryKey: ["freight-tables"] });
      if (tableError) {
        toast.warning(`${carrier.name} cadastrada, mas a tabela não foi importada: ${tableError}`);
      } else {
        toast.success(
          table
            ? `${carrier.name} cadastrada com a tabela "${table}"`
            : `${carrier.name} cadastrada`,
        );
      }
      closeCreate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // --- Editar: completa CNPJ de quem veio sem, ajusta contato, inativa.
  const [editing, setEditing] = useState<CarrierItem | null>(null);
  const [editForm, setEditForm] = useState<CarrierForm>(emptyForm);

  const startEdit = (carrier: CarrierItem) => {
    setEditing(carrier);
    setEditForm({
      name: carrier.name,
      legal_name: carrier.legal_name ?? "",
      cnpj: carrier.cnpj,
      origin_city: carrier.origin_city,
      origin_state: carrier.origin_state,
      contact_name: carrier.contact_name ?? "",
      contact_phone: carrier.contact_phone ?? "",
      contact_email: carrier.contact_email ?? "",
      status: carrier.status,
    });
  };

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<CarrierForm> }) =>
      api.patch(`/carriers/${id}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["carriers"] });
      toast.success("Cadastro atualizado");
      setEditing(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/carriers/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["carriers"] });
      toast.success("Transportadora excluída do cadastro");
      setEditing(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const saveEdit = () => {
    if (!editing) return;
    const body: Partial<CarrierForm> = {
      ...editForm,
      origin_state: editForm.origin_state.toUpperCase(),
    };
    // CNPJ só vai quando mudou: o backend confere na Receita e recusa trocar o
    // de uma transportadora que outras empresas usam.
    if (!editForm.cnpj.trim() || editForm.cnpj.trim() === editing.cnpj) delete body.cnpj;
    updateMutation.mutate({ id: editing.id, body });
  };

  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const toggleExpand = (id: string) => setExpandedId((prev) => (prev === id ? null : id));

  const freightByCarrier = (carrierId: string) =>
    (freightTables ?? []).filter((ft) => ft.carrier_id === carrierId);

  const carriers = (data ?? []).filter((c) => {
    const term = fold(search.trim());
    if (!term) return true;
    const digits = search.replace(/\D/g, "");
    return (
      fold(c.name).includes(term) ||
      fold(c.legal_name ?? "").includes(term) ||
      (digits.length >= 3 && c.cnpj.replace(/\D/g, "").includes(digits))
    );
  });
  const pendingCnpj = (data ?? []).filter((c) => !c.cnpj).length;
  const colSpan = isAdmin ? 8 : 7;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transportadoras"
        subtitle="Cadastro único das transportadoras, compartilhado por todas as empresas. Tabelas de frete e integrações são de cada empresa."
        actions={
          <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : closeCreate())}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-1 h-4 w-4" /> Nova
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-xl">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  Nova Transportadora
                  <FreightTableHelp />
                </DialogTitle>
                <DialogDescription>
                  Comece pelo CNPJ: se a transportadora já estiver no cadastro único, basta usá-la.
                  Se não estiver, os dados vêm da Receita Federal.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <div className="space-y-1.5">
                  <Label>CNPJ</Label>
                  <div className="flex gap-2">
                    <Input
                      value={form.cnpj}
                      placeholder="00.000.000/0000-00"
                      onChange={(e) => {
                        // Trocou o CNPJ depois de consultar: os dados vindos da
                        // Receita eram do CNPJ anterior e não podem ficar.
                        setForm(
                          lookup?.receita
                            ? { ...emptyForm, cnpj: e.target.value }
                            : { ...form, cnpj: e.target.value },
                        );
                        setLookup(null);
                      }}
                      onKeyDown={(e) => e.key === "Enter" && consultarCnpj()}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={lookingUp || !form.cnpj.trim()}
                      onClick={consultarCnpj}
                    >
                      <Search className="mr-1 h-4 w-4" />
                      {lookingUp ? "Consultando..." : "Consultar"}
                    </Button>
                  </div>
                  <p className="text-muted-foreground text-[11px]">
                    Aceita o CNPJ numérico e o alfanumérico. Matriz e filiais (mesma raiz) são a
                    mesma transportadora.
                  </p>
                </div>

                {lookup?.registered ? (
                  <Alert>
                    <CircleCheck className="h-4 w-4" />
                    <AlertTitle>Já está no cadastro único</AlertTitle>
                    <AlertDescription>
                      <p>
                        <span className="text-foreground font-medium">
                          {lookup.registered.name}
                        </span>{" "}
                        · {lookup.registered.cnpj} · {lookup.registered.origin_city}/
                        {lookup.registered.origin_state}
                      </p>
                      <p className="mt-1">
                        Não é preciso cadastrar de novo: envie a tabela de frete ou conecte a API
                        direto na linha dela.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2 h-7 text-xs"
                        onClick={() => {
                          setSearch(lookup.registered!.name);
                          setExpandedId(lookup.registered!.id);
                          closeCreate();
                        }}
                      >
                        Ver no cadastro
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : lookup?.incomplete ? (
                  <Alert>
                    <CircleCheck className="h-4 w-4" />
                    <AlertTitle>
                      Já existe como &quot;{lookup.incomplete.name}&quot;, sem CNPJ
                    </AlertTitle>
                    <AlertDescription>
                      <p>
                        A Receita diz que este CNPJ é de{" "}
                        <span className="text-foreground font-medium">
                          {lookup.receita?.legal_name}
                        </span>
                        . Em vez de criar outro cadastro, complete o CNPJ do que já existe.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2 h-7 text-xs"
                        onClick={() => {
                          const existing = (data ?? []).find((c) => c.id === lookup.incomplete!.id);
                          const cnpj = lookup.receita?.cnpj ?? form.cnpj;
                          closeCreate();
                          if (existing) {
                            startEdit(existing);
                            setEditForm((f) => ({
                              ...f,
                              cnpj,
                              legal_name: f.legal_name || lookup.receita?.legal_name || "",
                            }));
                          }
                        }}
                      >
                        Completar &quot;{lookup.incomplete.name}&quot;
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    {lookup?.receita && (
                      <p className="text-muted-foreground text-xs">
                        Dados preenchidos pela Receita Federal · situação{" "}
                        <span className="text-foreground font-medium">
                          {lookup.receita.situation || "não informada"}
                        </span>
                      </p>
                    )}
                    {lookup?.receita &&
                      lookup.receita.situation &&
                      lookup.receita.situation.toUpperCase() !== "ATIVA" && (
                        <Alert variant="destructive">
                          <TriangleAlert className="h-4 w-4" />
                          <AlertDescription>
                            O CNPJ está com situação {lookup.receita.situation} na Receita.
                          </AlertDescription>
                        </Alert>
                      )}
                    <CarrierFields form={form} setForm={setForm} />
                    <div className="space-y-1.5 border rounded-md p-3 bg-muted/30">
                      <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <FileUp className="h-3.5 w-3.5" /> Tabela de frete (opcional)
                      </Label>
                      <Input
                        type="file"
                        accept=".json,application/json"
                        className="text-xs"
                        onChange={(e) => setTableFile(e.target.files?.[0] ?? null)}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Arquivo .json no formato de <code>examples/tabela-frete-*.json</code>. A
                        tabela entra ativa e já vale para as cotações da sua empresa.
                      </p>
                    </div>
                  </>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={closeCreate}>
                  Cancelar
                </Button>
                {!lookup?.registered && (
                  <Button
                    disabled={createMutation.isPending || !form.name.trim() || !form.cnpj.trim()}
                    onClick={() =>
                      createMutation.mutate({
                        body: { ...form, origin_state: form.origin_state.toUpperCase() },
                        file: tableFile,
                      })
                    }
                  >
                    {createMutation.isPending ? "Salvando..." : "Salvar"}
                  </Button>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-4 w-4" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, razão social ou CNPJ"
            className="pl-8"
          />
        </div>
        {pendingCnpj > 0 && (
          <span className="text-muted-foreground text-xs">
            {pendingCnpj} cadastro(s) sem CNPJ — complete para garantir que não haja duplicidade.
          </span>
        )}
      </div>
      <Card className="border-border/70 shadow-none">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-8" />
                <TableHead>Nome</TableHead>
                <TableHead>CNPJ</TableHead>
                <TableHead>Cidade origem</TableHead>
                <TableHead>Contato</TableHead>
                <TableHead>Integração</TableHead>
                <TableHead>Status</TableHead>
                {isAdmin && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="text-center py-8 text-muted-foreground">
                    Carregando...
                  </TableCell>
                </TableRow>
              ) : carriers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="text-center py-8 text-muted-foreground">
                    Nenhuma transportadora encontrada.
                  </TableCell>
                </TableRow>
              ) : (
                carriers.map((t) => {
                  const tables = freightByCarrier(t.id);
                  const isExpanded = expandedId === t.id;
                  return (
                    <Fragment key={t.id}>
                      <TableRow
                        className="cursor-pointer hover:bg-muted/50"
                        onClick={() => toggleExpand(t.id)}
                      >
                        <TableCell className="w-8">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{t.name}</div>
                          {t.legal_name && t.legal_name !== t.name && (
                            <div className="text-muted-foreground text-xs">{t.legal_name}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground tabular-nums">
                          {t.cnpj || (
                            <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                              <TriangleAlert className="h-3.5 w-3.5" /> CNPJ pendente
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {t.origin_city}, {t.origin_state}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {t.contact_name}
                          {t.contact_phone ? ` · ${t.contact_phone}` : ""}
                        </TableCell>
                        <TableCell>
                          {/* Integração é opcional e por transportadora: dá para
                              integrar só a Rodonaves e deixar as demais na tabela. */}
                          {!t.gateway ? (
                            <span className="text-muted-foreground text-xs">Por tabela</span>
                          ) : t.integrated ? (
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                <PlugZap className="h-3.5 w-3.5" /> Integrada
                              </span>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                title="Remover integração"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const cred = credentialsData?.find((c) => c.carrier_id === t.id);
                                  if (cred) removeCredential.mutate(cred.id);
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSecrets({});
                                setIntegrating(t);
                              }}
                            >
                              <Plug className="mr-1 h-3.5 w-3.5" /> Conectar
                            </Button>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={t.status} />
                        </TableCell>
                        {isAdmin && (
                          <TableCell className="w-10">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title={t.cnpj ? "Editar cadastro" : "Completar cadastro"}
                              onClick={(e) => {
                                e.stopPropagation();
                                startEdit(t);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                      {isExpanded && (
                        <TableRow className="hover:bg-transparent bg-muted/20">
                          <TableCell colSpan={colSpan} className="p-0">
                            <div className="px-6 py-3">
                              <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
                                Tabelas de Frete
                              </p>
                              {tables.length === 0 ? (
                                <p className="text-xs text-muted-foreground py-2">
                                  Nenhuma tabela cadastrada.
                                </p>
                              ) : (
                                <table className="w-full text-sm">
                                  <thead>
                                    <tr className="border-b text-left text-xs text-muted-foreground">
                                      <th className="py-1.5 pr-3 font-medium">Nome Tabela</th>
                                      <th className="py-1.5 pr-3 font-medium">Vigência</th>
                                      <th className="py-1.5 pr-3 font-medium">Rotas</th>
                                      <th className="py-1.5 pr-3 font-medium">Status</th>
                                      <th className="py-1.5 font-medium">Ações</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {tables.map((ft) => (
                                      <tr key={ft.id} className="border-b last:border-0">
                                        <td className="py-2 pr-3 font-medium">{ft.name}</td>
                                        <td className="py-2 pr-3 text-muted-foreground text-xs">
                                          {ft.start_date} a {ft.end_date}
                                        </td>
                                        <td className="py-2 pr-3 tabular-nums">
                                          {ft.routes_count ?? "-"}
                                        </td>
                                        <td className="py-2 pr-3">
                                          <StatusBadge status={ft.status} />
                                        </td>
                                        <td className="py-2">
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-7 text-xs"
                                            asChild
                                          >
                                            <a href={`/tabelas/${ft.id}`}>
                                              <Eye className="mr-1 h-3.5 w-3.5" /> Ver
                                            </a>
                                          </Button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editing?.cnpj ? "Editar" : "Completar"} {editing?.name}
            </DialogTitle>
            <DialogDescription>
              Este cadastro é compartilhado por todas as empresas: a alteração vale para todas.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>CNPJ</Label>
              <Input
                value={editForm.cnpj}
                placeholder="00.000.000/0000-00"
                onChange={(e) => setEditForm({ ...editForm, cnpj: e.target.value })}
              />
              <p className="text-muted-foreground text-[11px]">
                {editing?.cnpj
                  ? "Identifica a transportadora: só dá para corrigir enquanto nenhuma outra empresa a usa."
                  : "Veio do catálogo sem CNPJ. O número é conferido na Receita: o nome tem que ser o da empresa dona dele."}
              </p>
            </div>
            <CarrierFields form={editForm} setForm={setEditForm} />
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select
                value={editForm.status}
                onValueChange={(status) => setEditForm({ ...editForm, status })}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Ativa">Ativa</SelectItem>
                  <SelectItem value="Inativa">Inativa</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="sm:justify-between">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="text-destructive hover:text-destructive">
                  <Trash2 className="mr-1 h-4 w-4" /> Excluir
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Excluir {editing?.name} do cadastro?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Só é possível excluir uma transportadora que nenhuma empresa usa (sem tabela de
                    frete, cotação, contrato ou integração). Para deixar de usá-la, inative as suas
                    tabelas de frete e integrações.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => editing && deleteMutation.mutate(editing.id)}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    Excluir
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button disabled={updateMutation.isPending} onClick={saveEdit}>
                {updateMutation.isPending ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Os campos vêm do gateway: cada API exige segredos diferentes, e o
          backend valida contra a mesma lista. */}
      <Dialog
        open={integrating !== null}
        onOpenChange={(o) => {
          if (!o) {
            setIntegrating(null);
            setSecrets({});
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <TooltipProvider delayDuration={150}>
            <DialogHeader>
              <DialogTitle>Conectar {integrating?.name}</DialogTitle>
              <DialogDescription>
                Informe as credenciais de API fornecidas pela transportadora. Elas ficam
                criptografadas e nunca são exibidas depois de salvas.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              {(gatewayInfo()?.required_secrets ?? []).map((key) => (
                <div key={key} className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Label className="capitalize">{key.replace(/_/g, " ")}</Label>
                    {hintFor(key) && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={`O que é ${key.replace(/_/g, " ")}`}
                            className="text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="max-w-xs text-xs leading-relaxed">
                          {hintFor(key)}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                  <Input
                    type={key.includes("password") || key.includes("secret") ? "password" : "text"}
                    value={secrets[key] ?? ""}
                    autoComplete="off"
                    onChange={(e) => setSecrets({ ...secrets, [key]: e.target.value })}
                  />
                  {hintFor(key) && (
                    <p className="text-muted-foreground text-xs leading-relaxed">{hintFor(key)}</p>
                  )}
                </div>
              ))}
            </div>
            {gatewayInfo()?.documentation_url && (
              <p className="text-muted-foreground border-t pt-3 text-xs">
                Para mais instruções, consulte a{" "}
                <a
                  href={gatewayInfo()!.documentation_url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground font-medium underline underline-offset-2"
                >
                  documentação oficial da API
                  <ExternalLink className="ml-0.5 inline h-3 w-3 align-[-1px]" />
                </a>
                .
              </p>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setIntegrating(null);
                  setSecrets({});
                }}
              >
                Cancelar
              </Button>
              <Button
                disabled={saveCredential.isPending}
                onClick={() => {
                  if (!integrating?.gateway) return;
                  saveCredential.mutate({
                    carrier_id: integrating.id,
                    gateway: integrating.gateway,
                    secrets,
                  });
                }}
              >
                {saveCredential.isPending ? "Salvando..." : "Conectar"}
              </Button>
            </DialogFooter>
          </TooltipProvider>
        </DialogContent>
      </Dialog>
    </div>
  );
}
