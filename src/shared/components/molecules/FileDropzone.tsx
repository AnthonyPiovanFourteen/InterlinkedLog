import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/utils";

interface FileDropzoneProps {
  /** Extensões aceitas, ex.: [".xml"]. Arquivos fora delas vão para onReject. */
  accept: string[];
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  onReject?: (files: File[]) => void;
  title: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/**
 * Área de soltar arquivos: arrastar, clicar ou Enter/Espaço. Muda de estado
 * enquanto o arquivo passa por cima, para a pessoa saber que pode soltar.
 */
export function FileDropzone({
  accept,
  multiple,
  onFiles,
  onReject,
  title,
  hint,
  disabled,
  className,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // dragenter/dragleave disparam nos filhos também; o contador evita o “pisca”.
  const depth = useRef(0);

  const handle = (list: FileList | null) => {
    if (!list || disabled) return;
    const files = Array.from(list);
    const ok = files.filter((f) => accept.some((ext) => f.name.toLowerCase().endsWith(ext)));
    const bad = files.filter((f) => !ok.includes(f));
    if (ok.length) onFiles(multiple ? ok : ok.slice(0, 1));
    if (bad.length) onReject?.(bad);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    depth.current = 0;
    setOver(false);
    handle(e.dataTransfer.files);
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !disabled) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current -= 1;
        if (depth.current <= 0) setOver(false);
      }}
      onDrop={onDrop}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-8 text-center transition-[border-color,background-color] duration-(--dur-base) focus-visible:ring-2 focus-visible:ring-ring",
        over
          ? "border-primary bg-primary-subtle"
          : "border-border bg-surface-sunken/50 hover:border-primary/40 hover:bg-primary-subtle/50",
        disabled && "pointer-events-none opacity-60",
        className,
      )}
    >
      <motion.span
        animate={{ y: over ? -3 : 0, scale: over ? 1.06 : 1 }}
        transition={{ type: "spring", stiffness: 420, damping: 24 }}
        className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary"
      >
        <Upload className="h-5 w-5" />
      </motion.span>
      <p className="text-sm font-medium">{over ? "Pode soltar" : title}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={accept.join(",")}
        multiple={multiple}
        onChange={(e) => {
          handle(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
