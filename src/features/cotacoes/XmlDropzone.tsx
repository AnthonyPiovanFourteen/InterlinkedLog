import { useRef, useState, type DragEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, FileCode2, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { duration, ease } from "@/shared/motion";

interface XmlDropzoneProps {
  onFile: (file: File) => void;
  status: "idle" | "loading" | "success" | "error";
  message?: string;
}

/**
 * Atalho da nota fiscal: soltar o XML aqui preenche NF, CNPJs, CEPs,
 * endereços e totais. Aceita arrastar ou clicar (e Enter/Espaço pelo teclado).
 */
export function XmlDropzone({ onFile, status, message }: XmlDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [rejected, setRejected] = useState(false);

  const accept = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xml")) {
      setRejected(true);
      return;
    }
    setRejected(false);
    onFile(file);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    accept(e.dataTransfer.files?.[0]);
  };

  const state = rejected ? "error" : status;
  const text = rejected
    ? "Esse arquivo não é um XML de NF-e."
    : status === "loading"
      ? "Lendo a nota fiscal…"
      : status === "success"
        ? (message ?? "Dados da nota preenchidos. Confira abaixo.")
        : status === "error"
          ? (message ?? "Não foi possível ler este XML.")
          : null;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Enviar XML da NF-e"
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        "group relative flex cursor-pointer items-center gap-4 rounded-lg border border-dashed px-4 py-4 transition-[border-color,background-color] duration-(--dur-base) focus-visible:ring-2 focus-visible:ring-ring sm:px-5",
        over
          ? "border-primary bg-primary-subtle"
          : state === "success"
            ? "border-success/40 bg-success/5"
            : state === "error"
              ? "border-destructive/40 bg-destructive/5"
              : "border-border bg-surface-sunken/50 hover:border-primary/40 hover:bg-primary-subtle/60",
      )}
    >
      <motion.span
        animate={{ scale: over ? 1.08 : 1, rotate: over ? -4 : 0 }}
        transition={{ type: "spring", stiffness: 400, damping: 22 }}
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
          state === "success"
            ? "bg-success/12 text-success"
            : state === "error"
              ? "bg-destructive/10 text-destructive"
              : "bg-primary/10 text-primary",
        )}
      >
        {status === "loading" ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : state === "success" ? (
          <CheckCircle2 className="h-5 w-5" />
        ) : state === "error" ? (
          <AlertTriangle className="h-5 w-5" />
        ) : (
          <FileCode2 className="h-5 w-5" />
        )}
      </motion.span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {over ? "Solte o XML para preencher" : "Tem o XML da NF-e? Arraste aqui"}
        </p>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={text ?? "hint"}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: duration.fast, ease: ease.out }}
            className={cn(
              "text-xs",
              state === "success"
                ? "text-success"
                : state === "error"
                  ? "text-destructive"
                  : "text-muted-foreground",
            )}
            aria-live="polite"
          >
            {text ?? "ou clique para escolher. Preenche nota, endereços e carga de uma vez."}
          </motion.p>
        </AnimatePresence>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".xml,text/xml,application/xml"
        className="hidden"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
