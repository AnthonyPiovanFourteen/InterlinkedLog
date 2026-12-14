import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, FileCode2, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { detectFiscalType, fiscalTypeLabel } from "@/lib/fiscal";
import { Field } from "@/shared/components/molecules/Field";
import { FileDropzone } from "@/shared/components/molecules/FileDropzone";
import { DetailPanel } from "@/shared/components/organisms/DetailPanel";
import { duration, ease } from "@/shared/motion";

interface ContractOption {
  id: string;
  nf_number: string;
  carrier_name: string;
}

type ItemState = "waiting" | "uploading" | "done" | "error";

interface QueueItem {
  key: string;
  file: File;
  type: "NFE" | "CTE" | null;
  state: ItemState;
  message?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contracts: ContractOption[];
  /** Chamado ao fim do lote, com o id do último documento importado. */
  onImported: (lastId: string | null) => void;
}

/**
 * Importa vários XMLs de uma vez. O tipo (NF-e/CT-e) é lido do próprio
 * arquivo; cada um sobe em sequência com seu estado, e no fim fica o resumo
 * do que entrou e do que falhou (com o motivo devolvido pela API).
 */
export function ImportPanel({ open, onOpenChange, contracts, onImported }: Props) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [contractId, setContractId] = useState("none");
  const [running, setRunning] = useState(false);

  const finished =
    queue.length > 0 && queue.every((q) => q.state === "done" || q.state === "error");
  const ok = queue.filter((q) => q.state === "done").length;
  const failed = queue.filter((q) => q.state === "error").length;
  const pending = queue.filter((q) => q.state === "waiting").length;

  const patch = (key: string, p: Partial<QueueItem>) =>
    setQueue((q) => q.map((it) => (it.key === key ? { ...it, ...p } : it)));

  const add = async (files: File[]) => {
    const items = await Promise.all(
      files.map(async (file) => {
        const type = detectFiscalType(await file.text());
        return {
          key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
          file,
          type,
          state: (type ? "waiting" : "error") as ItemState,
          message: type ? undefined : "Não parece um XML de NF-e ou CT-e.",
        };
      }),
    );
    setQueue((q) => [...q.filter((it) => it.state !== "done"), ...items]);
  };

  const reject = (files: File[]) =>
    setQueue((q) => [
      ...q,
      ...files.map((file) => ({
        key: `${file.name}-${Math.random()}`,
        file,
        type: null,
        state: "error" as ItemState,
        message: "Só arquivos .xml.",
      })),
    ]);

  const run = async () => {
    setRunning(true);
    let lastId: string | null = null;
    // Em sequência: a fila mostra o progresso real e a API não recebe rajadas.
    for (const item of queue.filter((q) => q.state === "waiting")) {
      patch(item.key, { state: "uploading" });
      try {
        const fd = new FormData();
        fd.append("type", item.type ?? "NFE");
        fd.append("file", item.file);
        if (contractId !== "none") fd.append("contract_id", contractId);
        const res = await api.post<{ data?: { id?: string } }>("/fiscal-documents", fd);
        lastId = res.data?.id ?? lastId;
        patch(item.key, { state: "done" });
      } catch (err) {
        patch(item.key, {
          state: "error",
          message: err instanceof Error ? err.message : "Falha ao importar.",
        });
      }
    }
    setRunning(false);
    onImported(lastId);
  };

  const close = (o: boolean) => {
    if (running) return;
    onOpenChange(o);
    if (!o) {
      setQueue([]);
      setContractId("none");
    }
  };

  return (
    <DetailPanel
      open={open}
      onOpenChange={close}
      size="lg"
      title="Importar XML fiscal"
      description="NF-e ou CT-e já autorizados pela SEFAZ. O sistema armazena e vincula; não emite documentos."
      footer={
        finished && pending === 0 ? (
          <Button onClick={() => close(false)}>Concluir</Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => close(false)} disabled={running}>
              Cancelar
            </Button>
            <Button onClick={run} disabled={running || pending === 0}>
              {running && <Loader2 className="animate-spin" />}
              {running
                ? "Importando…"
                : `Importar ${pending > 0 ? pending : ""} ${pending === 1 ? "arquivo" : "arquivos"}`}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <FileDropzone
          accept={[".xml"]}
          multiple
          onFiles={add}
          onReject={reject}
          disabled={running}
          title="Arraste os XMLs aqui ou clique para escolher"
          hint="Pode soltar vários de uma vez. O tipo é reconhecido pelo conteúdo."
        />

        <Field
          label="Vincular a uma contratação"
          hint="Opcional. Vale para todos os arquivos deste envio."
          controlId="import-contract"
        >
          <Select value={contractId} onValueChange={setContractId} disabled={running}>
            <SelectTrigger id="import-contract">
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
        </Field>

        {finished && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn(
              "rounded-lg border px-4 py-3 text-sm",
              failed === 0 ? "border-success/30 bg-success/5" : "border-warning/40 bg-warning/10",
            )}
            role="status"
          >
            <span className="font-medium">
              {ok} {ok === 1 ? "importado" : "importados"}
            </span>
            {failed > 0 && (
              <span className="text-muted-foreground">
                {" "}
                · {failed} com erro — veja o motivo abaixo.
              </span>
            )}
          </motion.div>
        )}

        {queue.length > 0 && (
          <ul className="divide-y rounded-lg border">
            <AnimatePresence initial={false}>
              {queue.map((q) => (
                <motion.li
                  key={q.key}
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: duration.base, ease: ease.out }}
                  className="overflow-hidden"
                >
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <FileCode2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{q.file.name}</p>
                      {q.message ? (
                        <p className="text-xs text-destructive">{q.message}</p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {q.type ? fiscalTypeLabel(q.type) : "—"} ·{" "}
                          {(q.file.size / 1024).toLocaleString("pt-BR", {
                            maximumFractionDigits: 1,
                          })}{" "}
                          KB
                        </p>
                      )}
                    </div>
                    {q.state === "uploading" && (
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    )}
                    {q.state === "done" && <CheckCircle2 className="h-4 w-4 text-success" />}
                    {q.state === "error" && <AlertCircle className="h-4 w-4 text-destructive" />}
                    {(q.state === "waiting" || q.state === "error") && !running && (
                      <button
                        type="button"
                        onClick={() => setQueue((all) => all.filter((it) => it.key !== q.key))}
                        aria-label={`Remover ${q.file.name}`}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </DetailPanel>
  );
}
