import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { duration, ease } from "@/shared/motion";

interface FieldProps {
  label: ReactNode;
  /** Um único controle (Input, Select, Textarea…). Recebe id e aria-* automaticamente. */
  children: ReactElement<Record<string, unknown>>;
  hint?: ReactNode;
  /** Mensagem de erro. Com react-hook-form: `error={errors.campo?.message}`. */
  error?: string | null;
  required?: boolean;
  /**
   * Para controles compostos (Select do Radix), em que o id vai num filho
   * interno: passe o mesmo id aqui e no SelectTrigger.
   */
  controlId?: string;
  className?: string;
}

/**
 * Rótulo + controle + ajuda/erro, sempre na mesma ordem e espaçamento.
 * O erro entra deslizando no lugar da dica, sem empurrar o formulário de uma vez.
 */
export function Field({
  label,
  children,
  hint,
  error,
  required,
  controlId,
  className,
}: FieldProps) {
  const autoId = useId();
  const id = controlId ?? (children.props.id as string | undefined) ?? autoId;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  const control = isValidElement(children)
    ? cloneElement(children, {
        ...(controlId ? {} : { id }),
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy,
        "aria-required": required || undefined,
        className: cn(
          children.props.className as string | undefined,
          error && "border-destructive/60 focus-visible:ring-destructive/40",
        ),
      })
    : children;

  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="flex items-center gap-1">
        {label}
        {required && (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      {control}
      <AnimatePresence initial={false} mode="wait">
        {error ? (
          <motion.p
            key="error"
            id={errorId}
            role="alert"
            initial={{ opacity: 0, height: 0, y: -2 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: duration.base, ease: ease.out }}
            className="flex items-center gap-1 overflow-hidden text-xs text-destructive"
          >
            <AlertCircle className="h-3 w-3 shrink-0" />
            {error}
          </motion.p>
        ) : hint ? (
          <motion.p
            key="hint"
            id={hintId}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: duration.fast }}
            className="text-xs text-muted-foreground"
          >
            {hint}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
