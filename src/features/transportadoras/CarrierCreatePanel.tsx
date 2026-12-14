import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { CircleCheck, FileJson, Loader2, Search, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { Field } from "@/shared/components/molecules/Field";
import { FileDropzone } from "@/shared/components/molecules/FileDropzone";
import { DetailPanel } from "@/shared/components/organisms/DetailPanel";
import { duration, ease } from "@/shared/motion";
import { CarrierFields } from "./CarrierFields";
import { FreightTableHelp } from "./FreightTableHelp";
import { emptyForm, type CarrierForm, type CarrierItem, type CnpjLookup } from "./types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  carriers: CarrierItem[];
  /** CNPJ já está no cadastro único: mostra a transportadora existente. */
  onShowExisting: (id: string) => void;
  /** Existe no catálogo sem CNPJ: abre a edição já com o CNPJ da Receita. */
  onCompleteExisting: (carrier: CarrierItem, cnpj: string, legalName: string) => void;
  onCreated: (id: string) => void;
}

/**
 * Nova transportadora, começando pelo CNPJ: se ela já está no cadastro único,
 * a pessoa só usa; se não, os dados vêm da Receita e ela completa o resto.
 */
export function CarrierCreatePanel({
  open,
  onOpenChange,
  carriers,
  onShowExisting,
  onCompleteExisting,
  onCreated,
}: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<CarrierForm>(emptyForm);
  const [lookup, setLookup] = useState<CnpjLookup | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [tableFile, setTableFile] = useState<File | null>(null);
  const [attempted, setAttempted] = useState(false);

  const reset = () => {
    setForm(emptyForm);
    setLookup(null);
    setTableFile(null);
    setAttempted(false);
  };

  const close = () => {
    onOpenChange(false);
    reset();
  };

  const consultar = async () => {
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
        toast.info("CNPJ não encontrado na Receita — preencha os dados manualmente.");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLookingUp(false);
    }
  };

  const create = useMutation({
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
      void queryClient.invalidateQueries({ queryKey: ["carriers"] });
      void queryClient.invalidateQueries({ queryKey: ["freight-tables"] });
      if (tableError) {
        toast.warning(`${carrier.name} cadastrada, mas a tabela não foi importada.`, {
          description: tableError,
        });
      } else {
        toast.success(
          table
            ? `${carrier.name} cadastrada com a tabela “${table}”.`
            : `${carrier.name} cadastrada.`,
        );
      }
      onCreated(carrier.id);
      close();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const errors: Partial<Record<keyof CarrierForm, string>> = attempted
    ? {
        ...(!form.name.trim() && { name: "Informe o nome fantasia." }),
        ...(!form.cnpj.trim() && { cnpj: "Informe o CNPJ." }),
      }
    : {};

  const submit = () => {
    setAttempted(true);
    if (!form.name.trim() || !form.cnpj.trim()) return;
    create.mutate({
      body: { ...form, origin_state: form.origin_state.toUpperCase() },
      file: tableFile,
    });
  };

  const inactive = lookup?.receita?.situation && lookup.receita.situation.toUpperCase() !== "ATIVA";
  const showForm = !lookup?.registered && !lookup?.incomplete;

  return (
    <DetailPanel
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          Nova transportadora <FreightTableHelp />
        </span>
      }
      description="Comece pelo CNPJ: se ela já estiver no cadastro único, basta usar. Se não, os dados vêm da Receita Federal."
      footer={
        <>
          <Button variant="outline" onClick={close}>
            Cancelar
          </Button>
          {showForm && (
            <Button onClick={submit} disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" />}
              Cadastrar
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void consultar();
          }}
          className="flex items-end gap-2"
        >
          <Field
            label="CNPJ"
            required
            error={errors.cnpj}
            hint="Numérico ou alfanumérico. Matriz e filiais (mesma raiz) são a mesma transportadora."
            className="flex-1"
          >
            <Input
              value={form.cnpj}
              placeholder="00.000.000/0000-00"
              autoFocus
              autoComplete="off"
              onChange={(e) => {
                // Trocou o CNPJ depois de consultar: os dados da Receita eram do anterior.
                setForm(
                  lookup?.receita
                    ? { ...emptyForm, cnpj: e.target.value }
                    : { ...form, cnpj: e.target.value },
                );
                setLookup(null);
              }}
            />
          </Field>
          <Button
            type="submit"
            variant="secondary"
            className="mb-[22px]"
            disabled={lookingUp || !form.cnpj.trim()}
          >
            {lookingUp ? <Loader2 className="animate-spin" /> : <Search />}
            Consultar
          </Button>
        </form>

        <AnimatePresence mode="wait" initial={false}>
          {lookup?.registered ? (
            <motion.div
              key="registered"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="rounded-lg border border-success/30 bg-success/5 p-4"
            >
              <p className="flex items-center gap-2 text-sm font-medium">
                <CircleCheck className="h-4 w-4 text-success" /> Já está no cadastro único
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{lookup.registered.name}</span> ·{" "}
                {lookup.registered.cnpj} · {lookup.registered.origin_city}/
                {lookup.registered.origin_state}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Não precisa cadastrar de novo: envie a tabela de frete ou conecte a API nela.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() => {
                  onShowExisting(lookup.registered!.id);
                  close();
                }}
              >
                Abrir {lookup.registered.name}
              </Button>
            </motion.div>
          ) : lookup?.incomplete ? (
            <motion.div
              key="incomplete"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="rounded-lg border border-info/30 bg-info/5 p-4"
            >
              <p className="text-sm font-medium">
                Já existe como “{lookup.incomplete.name}”, sem CNPJ
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                A Receita diz que este CNPJ é de{" "}
                <span className="font-medium text-foreground">{lookup.receita?.legal_name}</span>.
                Em vez de criar outro cadastro, complete o que já existe.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() => {
                  const existing = carriers.find((c) => c.id === lookup.incomplete!.id);
                  if (existing)
                    onCompleteExisting(
                      existing,
                      lookup.receita?.cnpj ?? form.cnpj,
                      lookup.receita?.legal_name ?? "",
                    );
                  close();
                }}
              >
                Completar “{lookup.incomplete.name}”
              </Button>
            </motion.div>
          ) : (
            <motion.div
              key="form"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="space-y-6"
            >
              {lookup?.receita && (
                <p className="text-xs text-muted-foreground">
                  Dados preenchidos pela Receita Federal · situação{" "}
                  <span className="font-medium text-foreground">
                    {lookup.receita.situation || "não informada"}
                  </span>
                </p>
              )}
              {inactive && (
                <p className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  <TriangleAlert className="h-4 w-4 shrink-0" /> O CNPJ está com situação{" "}
                  {lookup!.receita!.situation} na Receita.
                </p>
              )}

              <CarrierFields form={form} setForm={setForm} errors={errors} />

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Tabela de frete (opcional)</h3>
                <p className="text-xs text-muted-foreground">
                  Arquivo .json no formato de <code>examples/tabela-frete-*.json</code>. Entra ativa
                  e já vale para as cotações da sua empresa.
                </p>
                {tableFile ? (
                  <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
                    <FileJson className="h-4 w-4 text-primary" />
                    <span className="min-w-0 flex-1 truncate text-sm">{tableFile.name}</span>
                    <button
                      type="button"
                      onClick={() => setTableFile(null)}
                      aria-label="Remover arquivo"
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <FileDropzone
                    accept={[".json"]}
                    onFiles={(f) => setTableFile(f[0] ?? null)}
                    onReject={() => toast.error("A tabela precisa ser um arquivo .json.")}
                    title="Arraste a tabela .json ou clique"
                    className="py-5"
                  />
                )}
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </DetailPanel>
  );
}
