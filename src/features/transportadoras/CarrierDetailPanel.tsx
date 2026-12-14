import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Pencil,
  Plug,
  PlugZap,
  Table2,
  Trash2,
  TriangleAlert,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { CopyButton } from "@/shared/components/atoms/CopyButton";
import { Field } from "@/shared/components/molecules/Field";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { DetailPanel, DetailRow } from "@/shared/components/organisms/DetailPanel";
import { CarrierFields } from "./CarrierFields";
import {
  emptyForm,
  type CarrierForm,
  type CarrierItem,
  type CredentialItem,
  type FreightTableItem,
} from "./types";

const fmtDay = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
};

export function formFromCarrier(c: CarrierItem): CarrierForm {
  return {
    name: c.name,
    legal_name: c.legal_name ?? "",
    cnpj: c.cnpj,
    origin_city: c.origin_city,
    origin_state: c.origin_state,
    contact_name: c.contact_name ?? "",
    contact_phone: c.contact_phone ?? "",
    contact_email: c.contact_email ?? "",
    status: c.status,
  };
}

interface Props {
  carrier: CarrierItem | null;
  isAdmin: boolean;
  tables: FreightTableItem[];
  credential: CredentialItem | undefined;
  /** Abre já em modo de edição, com valores pré-preenchidos (ex.: CNPJ vindo da Receita). */
  editPreset: Partial<CarrierForm> | null;
  onClose: () => void;
  onConnect: (c: CarrierItem) => void;
  onChanged: (id: string) => void;
}

export function CarrierDetailPanel({
  carrier: current,
  isAdmin,
  tables,
  credential,
  editPreset,
  onClose,
  onConnect,
  onChanged,
}: Props) {
  const queryClient = useQueryClient();
  const last = useRef(current);
  if (current) last.current = current;
  const carrier = current ?? last.current;

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<CarrierForm>(emptyForm);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnplug, setConfirmUnplug] = useState(false);

  useEffect(() => {
    if (current && editPreset) {
      setForm({ ...formFromCarrier(current), ...editPreset });
      setEditing(true);
    }
  }, [current, editPreset]);

  const startEdit = () => {
    if (!carrier) return;
    setForm(formFromCarrier(carrier));
    setEditing(true);
  };

  const refresh = (id: string) => {
    void queryClient.invalidateQueries({ queryKey: ["carriers"] });
    void queryClient.invalidateQueries({ queryKey: ["carrier-credentials"] });
    onChanged(id);
  };

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<CarrierForm> }) =>
      api.patch(`/carriers/${id}`, body),
    onSuccess: (_d, v) => {
      refresh(v.id);
      setEditing(false);
      toast.success("Cadastro atualizado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/carriers/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["carriers"] });
      toast.success("Transportadora excluída do cadastro.");
      setConfirmDelete(false);
      setEditing(false);
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const unplug = useMutation({
    mutationFn: (id: string) => api.delete(`/carrier-credentials/${id}`),
    onSuccess: () => {
      if (carrier) refresh(carrier.id);
      setConfirmUnplug(false);
      toast.success("Integração removida. As cotações voltam a usar a tabela de frete.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const save = () => {
    if (!carrier) return;
    const body: Partial<CarrierForm> = { ...form, origin_state: form.origin_state.toUpperCase() };
    // CNPJ só vai quando mudou: o backend confere na Receita e recusa trocar o
    // de uma transportadora que outras empresas usam.
    if (!form.cnpj.trim() || form.cnpj.trim() === carrier.cnpj) delete body.cnpj;
    update.mutate({ id: carrier.id, body });
  };

  return (
    <>
      <DetailPanel
        open={!!current}
        onOpenChange={(o) => {
          if (!o) {
            setEditing(false);
            onClose();
          }
        }}
        size="lg"
        title={
          carrier
            ? editing
              ? `${carrier.cnpj ? "Editar" : "Completar"} ${carrier.name}`
              : carrier.name
            : ""
        }
        badge={carrier && !editing && <StatusBadge status={carrier.status} />}
        description={
          editing
            ? "Cadastro compartilhado por todas as empresas: a alteração vale para todas."
            : carrier?.legal_name && carrier.legal_name !== carrier.name
              ? carrier.legal_name
              : undefined
        }
        footer={
          carrier &&
          isAdmin &&
          (editing ? (
            <>
              <Button
                variant="ghost"
                className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 /> Excluir
              </Button>
              <Button variant="outline" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button onClick={save} disabled={update.isPending || !form.name.trim()}>
                {update.isPending && <Loader2 className="animate-spin" />}
                Salvar
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={startEdit}>
              <Pencil /> {carrier.cnpj ? "Editar cadastro" : "Completar cadastro"}
            </Button>
          ))
        }
      >
        {carrier &&
          (editing ? (
            <div className="space-y-5">
              <Field
                label="CNPJ"
                hint={
                  carrier.cnpj
                    ? "Identifica a transportadora: só dá para corrigir enquanto nenhuma outra empresa a usa."
                    : "Veio do catálogo sem CNPJ. O número é conferido na Receita: o nome tem que ser o da empresa dona dele."
                }
              >
                <Input
                  value={form.cnpj}
                  placeholder="00.000.000/0000-00"
                  onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
                />
              </Field>
              <CarrierFields form={form} setForm={setForm} />
              <Field
                label="Status"
                controlId="carrier-status"
                hint="Inativa não aparece nas cotações."
              >
                <Select
                  value={form.status}
                  onValueChange={(status) => setForm({ ...form, status })}
                >
                  <SelectTrigger id="carrier-status" className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Ativa">Ativa</SelectItem>
                    <SelectItem value="Inativa">Inativa</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          ) : (
            <div className="space-y-6">
              {!carrier.cnpj && (
                <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground dark:text-warning" />
                  Sem CNPJ: complete o cadastro para evitar duplicidade entre empresas.
                </p>
              )}

              <dl className="grid grid-cols-2 gap-4">
                <DetailRow label="CNPJ">
                  {carrier.cnpj ? (
                    <span className="flex items-center gap-1">
                      <span className="num">{carrier.cnpj}</span>
                      <CopyButton value={carrier.cnpj} label="Copiar CNPJ" className="h-6 w-6" />
                    </span>
                  ) : (
                    "—"
                  )}
                </DetailRow>
                <DetailRow label="Matriz">
                  {carrier.origin_city}/{carrier.origin_state}
                </DetailRow>
                <DetailRow label="Contato">{carrier.contact_name || "—"}</DetailRow>
                <DetailRow label="Telefone">
                  {carrier.contact_phone ? (
                    <a href={`tel:${carrier.contact_phone}`} className="hover:underline">
                      {carrier.contact_phone}
                    </a>
                  ) : (
                    "—"
                  )}
                </DetailRow>
                <DetailRow label="E-mail">
                  {carrier.contact_email ? (
                    <a
                      href={`mailto:${carrier.contact_email}`}
                      className="break-all hover:underline"
                    >
                      {carrier.contact_email}
                    </a>
                  ) : (
                    "—"
                  )}
                </DetailRow>
              </dl>

              {/* Integração é opcional e por transportadora. */}
              <section className="space-y-2">
                <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Cotação por API
                </h3>
                {!carrier.gateway ? (
                  <p className="rounded-lg border bg-surface-sunken px-3 py-2.5 text-sm text-muted-foreground">
                    Esta transportadora não tem API integrada: as cotações usam a tabela de frete.
                  </p>
                ) : carrier.integrated ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/5 px-3 py-2.5">
                    <span className="flex items-center gap-2 text-sm font-medium text-success">
                      <PlugZap className="h-4 w-4" /> Conectada · preços em tempo real
                    </span>
                    {credential && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setConfirmUnplug(true)}
                      >
                        <Unplug /> Desconectar
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <span className="text-sm text-muted-foreground">
                      Tem API disponível. Conecte para cotar com preço em tempo real.
                    </span>
                    <Button size="sm" onClick={() => onConnect(carrier)}>
                      <Plug /> Conectar
                    </Button>
                  </div>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Tabelas de frete da sua empresa
                </h3>
                {tables.length === 0 ? (
                  <div className="rounded-lg border border-dashed">
                    <EmptyState
                      size="compact"
                      icon={Table2}
                      title="Nenhuma tabela"
                      description="Sem tabela nem API, esta transportadora não aparece nas cotações."
                    />
                  </div>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {tables.map((t) => (
                      <li key={t.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                        <Table2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{t.name}</p>
                          <p className="num text-xs text-muted-foreground">
                            {t.origin_city && `Saindo de ${t.origin_city} · `}
                            {fmtDay(t.validity_start)} a {fmtDay(t.validity_end)}
                            {t.routes_count != null && ` · ${t.routes_count} rotas`}
                            {t.weight_ranges_count != null &&
                              ` · ${t.weight_ranges_count} faixas de peso`}
                          </p>
                        </div>
                        <StatusBadge status={t.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ))}
      </DetailPanel>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {carrier?.name} do cadastro?</AlertDialogTitle>
            <AlertDialogDescription>
              Só é possível excluir uma transportadora que nenhuma empresa usa (sem tabela, cotação,
              contrato ou integração). Para deixar de usá-la, inative as suas tabelas e integrações.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => carrier && remove.mutate(carrier.id)}
            >
              {remove.isPending && <Loader2 className="animate-spin" />}
              Excluir
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmUnplug} onOpenChange={setConfirmUnplug}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar a API da {carrier?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              As credenciais são apagadas e as cotações voltam a usar a tabela de frete. Para
              reconectar, será preciso informá-las de novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter conectada</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={unplug.isPending}
              onClick={() => credential && unplug.mutate(credential.id)}
            >
              {unplug.isPending && <Loader2 className="animate-spin" />}
              Desconectar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
