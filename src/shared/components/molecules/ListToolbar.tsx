import { useEffect, useId, useRef, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { spring } from "@/shared/motion";

/* ------------------------------------------------------------- SearchInput */

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Espera o usuário parar de digitar antes de chamar onChange (para buscas no servidor). */
  debounceMs?: number;
  className?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Buscar…",
  debounceMs = 0,
  className,
}: SearchInputProps) {
  const [local, setLocal] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setLocal(value), [value]);

  useEffect(() => {
    if (!debounceMs || local === value) return;
    const id = setTimeout(() => onChange(local), debounceMs);
    return () => clearTimeout(id);
  }, [local, debounceMs, onChange, value]);

  const set = (v: string) => {
    setLocal(v);
    if (!debounceMs) onChange(v);
  };

  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        value={local}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && local) {
            e.stopPropagation();
            set("");
            if (debounceMs) onChange("");
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-8 text-sm shadow-xs outline-none transition-[border-color,box-shadow] duration-(--dur-fast) placeholder:text-muted-foreground hover:border-primary/30 focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
      />
      {local && (
        <button
          type="button"
          onClick={() => {
            set("");
            if (debounceMs) onChange("");
            inputRef.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Limpar busca"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- FilterChips */

export interface ChipOption<V extends string> {
  value: V;
  label: string;
  /** Quantos itens caem neste filtro. Omitido quando o servidor é quem filtra. */
  count?: number;
}

interface FilterChipsProps<V extends string> {
  options: ChipOption<V>[];
  value: V;
  onChange: (value: V) => void;
  label: string;
  className?: string;
}

/**
 * Filtro de escolha única em “pílulas”. Substitui o Select de status: as
 * opções ficam à vista e o realce desliza para a escolhida.
 */
export function FilterChips<V extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: FilterChipsProps<V>) {
  const groupId = useId();
  return (
    <LayoutGroup id={groupId}>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          "-mx-1 flex max-w-full items-center gap-1 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]",
          className,
        )}
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const i = options.findIndex((o) => o.value === value);
          const next =
            options[(i + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length];
          onChange(next.value);
          const el = e.currentTarget.querySelector<HTMLButtonElement>(
            `[data-value="${CSS.escape(next.value)}"]`,
          );
          el?.focus();
        }}
      >
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              data-value={o.value}
              onClick={() => onChange(o.value)}
              className={cn(
                "relative isolate inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-(--dur-fast) focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {active && (
                <motion.span
                  layoutId="chip-active"
                  transition={spring.snappy}
                  className="absolute inset-0 -z-10 rounded-full bg-primary"
                  aria-hidden="true"
                />
              )}
              {o.label}
              {o.count !== undefined && (
                <span
                  className={cn(
                    "num rounded-full px-1.5 text-2xs",
                    active ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground",
                  )}
                >
                  {o.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
