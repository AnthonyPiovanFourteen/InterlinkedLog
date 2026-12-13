import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";
import { computeQuotationTotals } from "@/lib/quotation";

export const Route = createFileRoute("/cotacoes/nova")({
  head: () => ({ meta: [{ title: "Nova Cotação · InterlinkedLog" }] }),
  component: NovaCotacao,
});

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="border-border/70 shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

const initialForm = {
  nf_number: "",
  sender_cnpj: "",
  receiver_cnpj: "",
  origin_cep: "",
  destination_cep: "",
  collection_date: "",
  modal: "",
  operation_type: "",
  freight_condition: "",
  origin_street: "",
  origin_number: "",
  origin_complement: "",
  origin_district: "",
  destination_street: "",
  destination_number: "",
  destination_complement: "",
  destination_district: "",
  weight: "",
  boxes: "",
  volume: "",
  cargo_value: "",
};

type FormState = typeof initialForm;

interface ItemForm {
  description: string;
  product_code: string;
  product_class: string;
  quantity: string;
  unit_value: string;
  weight: string;
  width: string;
  height: string;
  depth: string;
  notes: string;
}

function emptyItem(): ItemForm {
  return {
    description: "",
    product_code: "",
    product_class: "",
    quantity: "1",
    unit_value: "",
    weight: "",
    width: "",
    height: "",
    depth: "",
    notes: "",
  };
}

function numberOrZero(value: string): number {
  return Number(value) || 0;
}

function optionalNumber(value: string): number | undefined {
  return value.trim() === "" ? undefined : Number(value);
}

function NovaCotacao() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [xmlStatus, setXmlStatus] = useState<"idle" | "success" | "error">("idle");
  const [xmlMessage, setXmlMessage] = useState("");
  const [form, setForm] = useState<FormState>(initialForm);
  const [items, setItems] = useState<ItemForm[]>([]);

  const totals = useMemo(
    () =>
      computeQuotationTotals(
        items.map((item) => ({
          quantity: numberOrZero(item.quantity),
          unitValue: numberOrZero(item.unit_value),
          weight: numberOrZero(item.weight),
          width: optionalNumber(item.width),
          height: optionalNumber(item.height),
          depth: optionalNumber(item.depth),
        })),
      ),
    [items],
  );
  const hasItems = items.length > 0;

  const parseMutation = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("xml", file);
      return api.post<{ data: Record<string, string | number> }>("/quotations/parse-xml", fd);
    },
    onSuccess: (res) => {
      const d = res.data;
      setForm({
        ...initialForm,
        nf_number: String(d.nf_number ?? ""),
        sender_cnpj: String(d.sender_cnpj ?? ""),
        receiver_cnpj: String(d.receiver_cnpj ?? ""),
        origin_cep: String(d.origin_cep ?? ""),
        destination_cep: String(d.destination_cep ?? ""),
        origin_street: String(d.origin_street ?? ""),
        origin_number: String(d.origin_number ?? ""),
        origin_complement: String(d.origin_complement ?? ""),
        origin_district: String(d.origin_district ?? ""),
        destination_street: String(d.destination_street ?? ""),
        destination_number: String(d.destination_number ?? ""),
        destination_complement: String(d.destination_complement ?? ""),
        destination_district: String(d.destination_district ?? ""),
        weight: String(d.weight ?? ""),
        boxes: String(d.boxes ?? ""),
        volume: String(d.volume ?? ""),
        cargo_value: String(d.cargo_value ?? ""),
      });
      setItems([]);
      setXmlStatus("success");
      setXmlMessage("XML processado com sucesso!");
    },
    onError: (err: Error) => {
      setXmlStatus("error");
      setXmlMessage(err.message);
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      api.post<{ data: { id: string } }>("/quotations", data),
    onSuccess: (res) => {
      navigate({ to: "/cotacoes/resultado", search: { id: res.data.id } });
    },
    onError: (err: Error) => setError(err.message),
  });

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setXmlStatus("idle");
    setXmlMessage("");
    parseMutation.mutate(file);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError("");

    const payload: Record<string, unknown> = {
      ...form,
      collection_date: form.collection_date || null,
      modal: form.modal || null,
      operation_type: form.operation_type || null,
      freight_condition: form.freight_condition || null,
      origin_street: form.origin_street || null,
      origin_number: form.origin_number || null,
      origin_complement: form.origin_complement || null,
      origin_district: form.origin_district || null,
      destination_street: form.destination_street || null,
      destination_number: form.destination_number || null,
      destination_complement: form.destination_complement || null,
      destination_district: form.destination_district || null,
      weight: hasItems ? totals.weight : numberOrZero(form.weight),
      boxes: hasItems ? totals.boxes : numberOrZero(form.boxes),
      volume: hasItems ? totals.volume : numberOrZero(form.volume),
      cargo_value: hasItems ? totals.cargoValue : numberOrZero(form.cargo_value),
    };

    if (hasItems) {
      payload.items = items.map((item) => ({
        description: item.description,
        product_code: item.product_code || null,
        product_class: item.product_class || null,
        quantity: numberOrZero(item.quantity),
        unit_value: numberOrZero(item.unit_value),
        weight: numberOrZero(item.weight),
        width: optionalNumber(item.width),
        height: optionalNumber(item.height),
        depth: optionalNumber(item.depth),
        notes: item.notes || null,
      }));
    }

    createMutation.mutate(payload);
  };

  const setField = (field: keyof FormState, value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const update = (field: keyof FormState) => (e: ChangeEvent<HTMLInputElement>) =>
    setField(field, e.target.value);

  const updateItem = (index: number, field: keyof ItemForm, value: string) =>
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );

  const addItem = () => setItems((current) => [...current, emptyItem()]);
  const removeItem = (index: number) =>
    setItems((current) => current.filter((_, i) => i !== index));

  const limpar = () => {
    setForm(initialForm);
    setItems([]);
    setXmlStatus("idle");
    setXmlMessage("");
    setError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="space-y-5 max-w-6xl">
      <PageHeader
        title="Nova Cotação"
        subtitle="Faça upload de um XML de NF-e ou preencha manualmente."
        actions={
          <Button variant="ghost" asChild>
            <Link to="/cotacoes">Cancelar</Link>
          </Button>
        }
      />
      <form onSubmit={handleSubmit}>
        <Card className="border-border/70 shadow-none">
          <CardContent className="p-6">
            <div
              className="flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => fileInputRef.current?.click()}
            >
              {parseMutation.isPending ? (
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              ) : xmlStatus === "success" ? (
                <Check className="h-8 w-8 text-success" />
              ) : xmlStatus === "error" ? (
                <AlertTriangle className="h-8 w-8 text-destructive" />
              ) : (
                <Upload className="h-8 w-8 text-muted-foreground" />
              )}
              <div>
                <p className="text-sm font-medium">
                  {parseMutation.isPending
                    ? "Processando XML..."
                    : "Arraste um XML de NF-e ou clique para selecionar"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">Arquivos .xml</p>
              </div>
              {xmlMessage && (
                <p
                  className={`text-xs ${xmlStatus === "success" ? "text-success" : "text-destructive"}`}
                >
                  {xmlMessage}
                </p>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
          </CardContent>
        </Card>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <p className="text-xs text-muted-foreground font-medium whitespace-nowrap">
            OU preencha manualmente
          </p>
          <div className="h-px flex-1 bg-border" />
        </div>

        <Section title="Dados da Nota" hint="Informações fiscais do embarque.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Número NF">
              <Input
                placeholder="000.000.000"
                value={form.nf_number}
                onChange={update("nf_number")}
                required
              />
            </Field>
            <Field label="CNPJ Remetente">
              <Input
                placeholder="00.000.000/0000-00"
                value={form.sender_cnpj}
                onChange={update("sender_cnpj")}
                required
              />
            </Field>
            <Field label="CNPJ Destinatário">
              <Input
                placeholder="00.000.000/0000-00"
                value={form.receiver_cnpj}
                onChange={update("receiver_cnpj")}
                required
              />
            </Field>
          </div>
        </Section>

        <div className="mt-4">
          <Section
            title="Coleta e transporte"
            hint="Endereços, janela de coleta e condições do frete."
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="CEP Origem">
                <Input
                  placeholder="00000-000"
                  value={form.origin_cep}
                  onChange={update("origin_cep")}
                  required
                />
              </Field>
              <Field label="CEP Destino">
                <Input
                  placeholder="00000-000"
                  value={form.destination_cep}
                  onChange={update("destination_cep")}
                  required
                />
              </Field>
              <Field label="Data prevista de coleta">
                <Input
                  type="date"
                  value={form.collection_date}
                  onChange={update("collection_date")}
                />
              </Field>
              <Field label="Modal">
                <Select value={form.modal} onValueChange={(v) => setField("modal", v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Qualquer" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rod">Rodoviário</SelectItem>
                    <SelectItem value="aer">Aéreo</SelectItem>
                    <SelectItem value="flu">Fluvial</SelectItem>
                    <SelectItem value="fer">Ferroviário</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Tipo de operação">
                <Select
                  value={form.operation_type}
                  onValueChange={(v) => setField("operation_type", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Qualquer" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="remessa">Remessa</SelectItem>
                    <SelectItem value="recebimento">Recebimento</SelectItem>
                    <SelectItem value="transferencia">Transferência</SelectItem>
                    <SelectItem value="cotacao">Cotação</SelectItem>
                    <SelectItem value="ecommerce">E-commerce</SelectItem>
                    <SelectItem value="outros">Outros</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Condição do frete">
                <Select
                  value={form.freight_condition}
                  onValueChange={(v) => setField("freight_condition", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Qualquer" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CIF">CIF — remetente paga</SelectItem>
                    <SelectItem value="FOB">FOB — destinatário paga</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Endereço de coleta
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Logradouro">
                    <Input value={form.origin_street} onChange={update("origin_street")} />
                  </Field>
                  <Field label="Número">
                    <Input value={form.origin_number} onChange={update("origin_number")} />
                  </Field>
                  <Field label="Complemento">
                    <Input value={form.origin_complement} onChange={update("origin_complement")} />
                  </Field>
                  <Field label="Bairro">
                    <Input value={form.origin_district} onChange={update("origin_district")} />
                  </Field>
                </div>
              </div>
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Endereço de entrega
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Logradouro">
                    <Input
                      value={form.destination_street}
                      onChange={update("destination_street")}
                    />
                  </Field>
                  <Field label="Número">
                    <Input
                      value={form.destination_number}
                      onChange={update("destination_number")}
                    />
                  </Field>
                  <Field label="Complemento">
                    <Input
                      value={form.destination_complement}
                      onChange={update("destination_complement")}
                    />
                  </Field>
                  <Field label="Bairro">
                    <Input
                      value={form.destination_district}
                      onChange={update("destination_district")}
                    />
                  </Field>
                </div>
              </div>
            </div>
          </Section>
        </div>

        <div className="mt-4">
          <Section
            title="Carga"
            hint="Informe os totais ou detalhe os itens para calcular a cubagem."
          >
            {!hasItems ? (
              <div className="grid gap-4 sm:grid-cols-4">
                <Field label="Peso total (kg)">
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="0,00"
                    value={form.weight}
                    onChange={update("weight")}
                    required
                  />
                </Field>
                <Field label="Caixas / volumes">
                  <Input
                    type="number"
                    placeholder="0"
                    value={form.boxes}
                    onChange={update("boxes")}
                    required
                  />
                </Field>
                <Field label="Cubagem total (m³)">
                  <Input
                    type="number"
                    step="0.001"
                    placeholder="0,000"
                    value={form.volume}
                    onChange={update("volume")}
                    required
                  />
                </Field>
                <Field label="Valor da mercadoria">
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="0,00"
                    value={form.cargo_value}
                    onChange={update("cargo_value")}
                    required
                  />
                </Field>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/30 p-3 text-sm sm:grid-cols-6">
                  <Total label="Peso real" value={`${totals.weight.toLocaleString("pt-BR")} kg`} />
                  <Total label="Volumes" value={String(totals.boxes)} />
                  <Total label="Cubagem" value={`${totals.volume.toLocaleString("pt-BR")} m³`} />
                  <Total label="Mercadoria" value={fmtCurr(totals.cargoValue)} />
                  <Total
                    label="Peso cubado"
                    value={`${totals.cubageWeight.toLocaleString("pt-BR")} kg`}
                  />
                  <Total
                    label="Peso faturável"
                    value={`${totals.billableWeight.toLocaleString("pt-BR")} kg`}
                  />
                </div>

                {items.map((item, index) => (
                  <div key={index} className="space-y-3 rounded-md border border-border p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">Item {index + 1}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeItem(index)}
                      >
                        <Trash2 className="mr-1 h-4 w-4" /> Remover
                      </Button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Descrição">
                        <Input
                          value={item.description}
                          onChange={(e) => updateItem(index, "description", e.target.value)}
                          placeholder="Ex.: caixa de papel"
                          required
                        />
                      </Field>
                      <Field label="Código do produto">
                        <Input
                          value={item.product_code}
                          onChange={(e) => updateItem(index, "product_code", e.target.value)}
                        />
                      </Field>
                      <Field label="Classe">
                        <Input
                          value={item.product_class}
                          onChange={(e) => updateItem(index, "product_class", e.target.value)}
                        />
                      </Field>
                      <Field label="Quantidade">
                        <Input
                          type="number"
                          step="0.001"
                          min="0.001"
                          value={item.quantity}
                          onChange={(e) => updateItem(index, "quantity", e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Valor unitário">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={item.unit_value}
                          onChange={(e) => updateItem(index, "unit_value", e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Peso unitário (kg)">
                        <Input
                          type="number"
                          step="0.001"
                          min="0"
                          value={item.weight}
                          onChange={(e) => updateItem(index, "weight", e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Largura (m)">
                        <Input
                          type="number"
                          step="0.001"
                          min="0"
                          value={item.width}
                          onChange={(e) => updateItem(index, "width", e.target.value)}
                        />
                      </Field>
                      <Field label="Altura (m)">
                        <Input
                          type="number"
                          step="0.001"
                          min="0"
                          value={item.height}
                          onChange={(e) => updateItem(index, "height", e.target.value)}
                        />
                      </Field>
                      <Field label="Profundidade (m)">
                        <Input
                          type="number"
                          step="0.001"
                          min="0"
                          value={item.depth}
                          onChange={(e) => updateItem(index, "depth", e.target.value)}
                        />
                      </Field>
                    </div>
                    <Field label="Observação do item">
                      <Input
                        value={item.notes}
                        onChange={(e) => updateItem(index, "notes", e.target.value)}
                      />
                    </Field>
                  </div>
                ))}

                <p className="text-xs text-muted-foreground">
                  O peso faturável usa o maior valor entre o peso real e o cubado (volume × 300
                  kg/m³). Cotações sem dimensões continuam usando o peso informado.
                </p>
              </div>
            )}

            <div className="mt-4">
              <Button type="button" variant="outline" onClick={addItem}>
                <Plus className="mr-1 h-4 w-4" /> Adicionar item detalhado
              </Button>
            </div>
          </Section>
        </div>

        {error && <p className="text-sm text-destructive mt-3">{error}</p>}
        <div className="flex items-center justify-end gap-2 mt-5">
          <Button variant="outline" type="button" onClick={limpar}>
            Limpar
          </Button>
          <Button type="submit" disabled={createMutation.isPending}>
            {createMutation.isPending ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-1.5 h-4 w-4" />
            )}
            Buscar Cotações
            <ArrowRight className="ml-1.5 h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  );
}
