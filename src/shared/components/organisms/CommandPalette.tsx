import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import {
  ArrowRight,
  ClipboardCheck,
  CornerDownLeft,
  FilePlus2,
  FileText,
  FileUp,
  Loader2,
  LogOut,
  Moon,
  Search,
  Sun,
  Truck,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { cn, fmtCurr } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { visibleGroups } from "@/shared/navigation";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";

/* ------------------------------------------------------------------ estado */

interface PaletteContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
}

const PaletteContext = createContext<PaletteContextValue | null>(null);

export function useCommandPalette() {
  const ctx = useContext(PaletteContext);
  if (!ctx) throw new Error("useCommandPalette deve ser usado dentro de CommandPaletteProvider");
  return ctx;
}

function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !isTypingTarget(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <PaletteContext.Provider value={{ open, setOpen }}>
      {children}
      <CommandPalette open={open} onOpenChange={setOpen} />
    </PaletteContext.Provider>
  );
}

/** "⌘" no Mac, "Ctrl" no resto. Começa em Ctrl para o SSR bater com o cliente. */
export function useModKey() {
  const [mod, setMod] = useState("Ctrl");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.userAgent)) setMod("⌘");
  }, []);
  return mod;
}

/* ------------------------------------------------------------------- busca */

interface QuotationHit {
  id: string;
  nf_number: string;
  destination_city: string;
  destination_state: string;
  status: string;
  best_value: number | null;
}

interface ContractHit {
  id: string;
  nf_number: string;
  carrier_name: string;
  document_number: string;
  cte_number: string | null;
  destination_city: string;
  status: string;
  final_value: number;
}

interface CarrierHit {
  id: string;
  name: string;
  cnpj: string;
  origin_city: string;
  origin_state: string;
  status: string;
}

/** Sem acento e sem caixa: "cotacao" acha "Cotação". */
const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const matches = (q: string, ...fields: (string | null | undefined)[]) =>
  fields.some((f) => norm(f).includes(q));

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/* --------------------------------------------------------------- interface */

const itemClass =
  "group relative flex cursor-pointer select-none items-center gap-3 rounded-md px-2.5 py-2 text-sm outline-none transition-colors duration-(--dur-fast) data-[selected=true]:bg-primary-subtle data-[selected=true]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0";

const headingClass =
  "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground";

function Item({
  icon: Icon,
  children,
  hint,
  onSelect,
  value,
}: {
  icon: typeof Search;
  children: ReactNode;
  hint?: ReactNode;
  onSelect: () => void;
  value: string;
}) {
  return (
    <CommandPrimitive.Item value={value} onSelect={onSelect} className={itemClass}>
      <Icon className="text-muted-foreground group-data-[selected=true]:text-primary" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint}
      <CornerDownLeft className="!size-3.5 text-muted-foreground opacity-0 transition-opacity duration-(--dur-fast) group-data-[selected=true]:opacity-100" />
    </CommandPrimitive.Item>
  );
}

function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const { isAdmin, logout } = useAuth();
  const { resolved, toggle } = useTheme();
  const [query, setQuery] = useState("");
  const q = norm(useDeferredValue(query).trim());
  const remoteQ = useDebounced(q, 220);
  const searching = remoteQ.length >= 2;

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const quotations = useQuery({
    queryKey: ["palette", "quotations", remoteQ],
    queryFn: () =>
      api
        .get<{ data: QuotationHit[] }>(`/quotations?search=${encodeURIComponent(remoteQ)}`)
        .then((r) => r.data.slice(0, 5)),
    enabled: open && searching,
    staleTime: 30_000,
  });

  // Contratos e transportadoras são listas curtas: busca uma vez e filtra aqui.
  const contracts = useQuery({
    queryKey: ["contracts"],
    queryFn: () => api.get<{ data: ContractHit[] }>("/contracts").then((r) => r.data),
    enabled: open && searching,
    staleTime: 60_000,
  });

  const carriers = useQuery({
    queryKey: ["carriers"],
    queryFn: () => api.get<{ data: CarrierHit[] }>("/carriers").then((r) => r.data),
    enabled: open && searching,
    staleTime: 60_000,
  });

  const go = useCallback(
    (fn: () => void) => {
      onOpenChange(false);
      // Deixa o diálogo começar a fechar antes de trocar de página.
      requestAnimationFrame(fn);
    },
    [onOpenChange],
  );

  const pages = useMemo(
    () =>
      visibleGroups(isAdmin)
        .flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })))
        .filter((i) => !q || matches(q, i.title, i.group, ...(i.keywords ?? []))),
    [isAdmin, q],
  );

  const actions = useMemo(
    () =>
      [
        {
          id: "nova-cotacao",
          label: "Nova cotação",
          icon: FilePlus2,
          run: () => navigate({ to: "/cotacoes/nova" }),
        },
        {
          id: "importar-xml",
          label: "Importar XML de nota fiscal",
          icon: FileUp,
          run: () => navigate({ to: "/documentos" }),
        },
        {
          id: "tema",
          label: resolved === "dark" ? "Usar tema claro" : "Usar tema escuro",
          icon: resolved === "dark" ? Sun : Moon,
          run: toggle,
        },
        { id: "sair", label: "Sair da conta", icon: LogOut, run: () => void logout() },
      ].filter((a) => !q || matches(q, a.label)),
    [q, navigate, resolved, toggle, logout],
  );

  const contractHits = searching
    ? (contracts.data ?? [])
        .filter((c) =>
          matches(
            remoteQ,
            c.nf_number,
            c.carrier_name,
            c.document_number,
            c.cte_number,
            c.destination_city,
          ),
        )
        .slice(0, 5)
    : [];

  const carrierHits = searching
    ? (carriers.data ?? [])
        .filter((c) => matches(remoteQ, c.name, c.cnpj, c.origin_city))
        .slice(0, 5)
    : [];

  const quotationHits = searching ? (quotations.data ?? []) : [];
  const loading = searching && (quotations.isFetching || contracts.isLoading || carriers.isLoading);
  const nothing =
    !loading &&
    pages.length === 0 &&
    actions.length === 0 &&
    quotationHits.length === 0 &&
    contractHits.length === 0 &&
    carrierHits.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12%] w-[calc(100%-2rem)] max-w-xl sm:top-[18%] translate-y-0 gap-0 overflow-hidden p-0 shadow-lg sm:rounded-xl [&>button:last-child]:hidden">
        <DialogTitle className="sr-only">Buscar e navegar</DialogTitle>
        <DialogDescription className="sr-only">
          Busque páginas, cotações, contratações e transportadoras, ou execute uma ação.
        </DialogDescription>
        <CommandPrimitive shouldFilter={false} loop className="flex flex-col">
          <div className="flex items-center gap-2.5 border-b px-4">
            {loading ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Buscar página, NF, CT-e, transportadora…"
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="kbd">Esc</kbd>
          </div>

          <CommandPrimitive.List
            className={cn(
              "max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain px-2 pb-2",
              headingClass,
            )}
          >
            {nothing && (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium">Nada encontrado para “{query.trim()}”</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tente o número da NF, do CT-e ou o nome da transportadora.
                </p>
              </div>
            )}

            {quotationHits.length > 0 && (
              <CommandPrimitive.Group heading="Cotações">
                {quotationHits.map((c) => (
                  <Item
                    key={c.id}
                    value={`cot-${c.id}`}
                    icon={FileText}
                    onSelect={() =>
                      go(() => navigate({ to: "/cotacoes/resultado", search: { id: c.id } }))
                    }
                    hint={<StatusBadge status={c.status} />}
                  >
                    NF {c.nf_number}
                    <span className="text-muted-foreground">
                      {" "}
                      · {c.destination_city}/{c.destination_state}
                      {c.best_value != null && <> · {fmtCurr(c.best_value)}</>}
                    </span>
                  </Item>
                ))}
              </CommandPrimitive.Group>
            )}

            {contractHits.length > 0 && (
              <CommandPrimitive.Group heading="Contratações">
                {contractHits.map((c) => (
                  <Item
                    key={c.id}
                    value={`ctr-${c.id}`}
                    icon={ClipboardCheck}
                    onSelect={() => go(() => navigate({ to: "/contratacoes" }))}
                    hint={<StatusBadge status={c.status} />}
                  >
                    NF {c.nf_number}
                    <span className="text-muted-foreground">
                      {" "}
                      · {c.carrier_name} → {c.destination_city}
                      {c.cte_number && <> · CT-e {c.cte_number}</>} ·{" "}
                      <span className="num">{fmtCurr(c.final_value)}</span>
                    </span>
                  </Item>
                ))}
              </CommandPrimitive.Group>
            )}

            {carrierHits.length > 0 && (
              <CommandPrimitive.Group heading="Transportadoras">
                {carrierHits.map((c) => (
                  <Item
                    key={c.id}
                    value={`car-${c.id}`}
                    icon={Truck}
                    onSelect={() => go(() => navigate({ to: "/transportadoras" }))}
                  >
                    {c.name}
                    <span className="text-muted-foreground">
                      {" "}
                      · {c.origin_city}/{c.origin_state}
                    </span>
                  </Item>
                ))}
              </CommandPrimitive.Group>
            )}

            {pages.length > 0 && (
              <CommandPrimitive.Group heading="Ir para">
                {pages.map((p) => (
                  <Item
                    key={p.url}
                    value={`page-${p.url}`}
                    icon={p.icon}
                    onSelect={() => go(() => navigate({ to: p.url }))}
                    hint={<span className="text-2xs text-muted-foreground">{p.group}</span>}
                  >
                    {p.title}
                  </Item>
                ))}
              </CommandPrimitive.Group>
            )}

            {actions.length > 0 && (
              <CommandPrimitive.Group heading="Ações">
                {actions.map((a) => (
                  <Item key={a.id} value={`act-${a.id}`} icon={a.icon} onSelect={() => go(a.run)}>
                    {a.label}
                  </Item>
                ))}
              </CommandPrimitive.Group>
            )}
          </CommandPrimitive.List>

          <div className="flex items-center gap-4 border-t bg-surface-sunken px-4 py-2 text-2xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <kbd className="kbd">↑</kbd>
              <kbd className="kbd">↓</kbd> navegar
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="kbd">↵</kbd> abrir
            </span>
            {!searching && q.length === 1 && (
              <span className="ml-auto flex items-center gap-1">
                <ArrowRight className="h-3 w-3" /> digite mais para buscar registros
              </span>
            )}
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
