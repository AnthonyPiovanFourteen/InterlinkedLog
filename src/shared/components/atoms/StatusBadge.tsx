import { cn } from "@/lib/utils";

type Tone = "success" | "warning" | "destructive" | "info" | "muted" | "primary";

const tones: Record<Tone, string> = {
  success: "bg-success/12 text-success border-success/25",
  warning: "bg-warning/15 text-warning-foreground border-warning/35 dark:text-warning",
  destructive: "bg-destructive/10 text-destructive border-destructive/25",
  info: "bg-info/12 text-info border-info/25",
  muted: "bg-muted text-muted-foreground border-border",
  primary: "bg-primary/10 text-primary border-primary/25",
};

const dots: Record<Tone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  info: "bg-info",
  muted: "bg-muted-foreground/60",
  primary: "bg-primary",
};

const statusMap: Record<string, Tone> = {
  Ativo: "success",
  Ativa: "success",
  Entregue: "success",
  Contratada: "success",
  CONTRATADA: "success",
  Pago: "success",
  Pendente: "warning",
  VALIDA: "info",
  Válida: "info",
  "Em Trânsito": "info",
  Coletado: "info",
  Agendado: "muted",
  Cancelada: "destructive",
  CANCELADA: "destructive",
  Cancelado: "destructive",
  Bloqueado: "destructive",
  Vencida: "destructive",
  Expirada: "destructive",
  EXPIRADA: "destructive",
  Inativa: "muted",
  Inativo: "muted",
  RECEBIDA: "warning",
  EM_CONFERENCIA: "info",
  APROVADA: "primary",
  CONTESTADA: "destructive",
  PAGA: "success",
  AUTORIZADA: "success",
  INUTILIZADA: "muted",
  DESCONHECIDA: "warning",
  Trial: "info",
  Rascunho: "muted",
  RASCUNHO: "muted",
  "Saiu para Entrega": "info",
  "Unidade de Distribuição": "info",
  "Coleta Agendada": "muted",
  Starter: "info",
  Pro: "primary",
  Enterprise: "success",
  Error: "destructive",
  ERROR: "destructive",
  Warning: "warning",
  WARNING: "warning",
  Info: "info",
  INFO: "info",
};

/** Códigos que chegam crus da API → rótulo legível. */
const labels: Record<string, string> = {
  VALIDA: "Válida",
  CONTRATADA: "Contratada",
  CANCELADA: "Cancelada",
  EXPIRADA: "Expirada",
  RASCUNHO: "Rascunho",
  RECEBIDA: "Recebida",
  EM_CONFERENCIA: "Em conferência",
  APROVADA: "Aprovada",
  CONTESTADA: "Contestada",
  PAGA: "Paga",
  AUTORIZADA: "Autorizada",
  INUTILIZADA: "Inutilizada",
  DESCONHECIDA: "Desconhecida",
  ERROR: "Erro",
  WARNING: "Alerta",
  INFO: "Info",
};

/** Estados em andamento: o ponto “respira” para indicar que algo está acontecendo agora. */
const live = new Set(["Em Trânsito", "Saiu para Entrega", "Coletado"]);

export function statusLabel(status: string) {
  return labels[status] ?? status;
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = statusMap[status] ?? "muted";
  const isLive = live.has(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-2xs font-medium",
        tones[tone],
        className,
      )}
    >
      <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
        {isLive && (
          <span
            className={cn(
              "absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 [animation-duration:2s]",
              dots[tone],
            )}
          />
        )}
        <span className={cn("relative inline-flex h-1.5 w-1.5 rounded-full", dots[tone])} />
      </span>
      {statusLabel(status)}
    </span>
  );
}
