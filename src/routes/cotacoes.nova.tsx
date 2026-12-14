import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, History, Loader2, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { FlowStepper } from "@/shared/components/molecules/FlowStepper";
import { api } from "@/lib/api";
import { duration, ease } from "@/shared/motion";
import {
  buildPayload,
  cargoTotals,
  emptyItem,
  initialForm,
  maskCep,
  validateStep,
  type CargoMode,
  type FormState,
  type ItemForm,
} from "@/features/cotacoes/form";
import { useQuoteDraft } from "@/features/cotacoes/useQuoteDraft";
import { XmlDropzone } from "@/features/cotacoes/XmlDropzone";
import { QuoteSummary, StepCarga, StepNota, StepRevisao } from "@/features/cotacoes/steps";

export const Route = createFileRoute("/cotacoes/nova")({
  head: () => ({ meta: [{ title: "Nova Cotação · InterlinkedLog" }] }),
  component: NovaCotacao,
});

const STEPS = [
  { id: "nota", label: "Nota e rota", description: "NF, CNPJs e CEPs" },
  { id: "carga", label: "Carga", description: "Peso, volumes e valor" },
  { id: "revisao", label: "Revisão", description: "Conferir e cotar" },
];

const STEP_TITLES = [
  "De onde para onde vai a carga?",
  "O que está sendo enviado?",
  "Tudo certo? Confira antes de cotar.",
];

function isBlank(d: { form: FormState; items: ItemForm[] }) {
  return Object.values(d.form).every((v) => v === "") && d.items.length === 0;
}

function NovaCotacao() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [form, setForm] = useState<FormState>(initialForm);
  const [items, setItems] = useState<ItemForm[]>([]);
  const [mode, setMode] = useState<CargoMode>("totais");
  // Erros só aparecem depois de a pessoa tentar avançar naquela etapa.
  const [attempted, setAttempted] = useState<Record<number, boolean>>({});
  const [serverError, setServerError] = useState("");
  const [xmlStatus, setXmlStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [xmlMessage, setXmlMessage] = useState<string>();
  const [draftNotice, setDraftNotice] = useState<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const draft = useQuoteDraft(isBlank);

  // Rascunho encontrado: restaura e avisa, com opção de começar do zero.
  useEffect(() => {
    const d = draft.restored;
    if (!d || isBlank(d)) return;
    setForm({ ...initialForm, ...d.form });
    setItems(d.items ?? []);
    setMode(d.mode ?? "totais");
    setStep(Math.min(d.step ?? 0, 1));
    setDraftNotice(d.savedAt);
  }, [draft.restored]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    draft.save({ form, items, mode, step });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, items, mode, step]);

  // Ao trocar de etapa, o foco vai para o título (leitores de tela anunciam a etapa).
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  const totals = useMemo(() => cargoTotals(form, items, mode), [form, items, mode]);
  const errors = attempted[step] ? validateStep(step, form, items, mode) : {};

  const parseMutation = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("xml", file);
      return api.post<{ data: Record<string, string | number> }>("/quotations/parse-xml", fd);
    },
    onMutate: () => {
      setXmlStatus("loading");
      setXmlMessage(undefined);
    },
    onSuccess: (res) => {
      const d = res.data;
      const s = (k: string) => String(d[k] ?? "");
      setForm((f) => ({
        ...initialForm,
        // O que não vem no XML (modal, data de coleta…) é preservado.
        collection_date: f.collection_date,
        modal: f.modal,
        operation_type: f.operation_type,
        freight_condition: f.freight_condition,
        nf_number: s("nf_number"),
        sender_cnpj: s("sender_cnpj"),
        receiver_cnpj: s("receiver_cnpj"),
        origin_cep: maskCep(s("origin_cep")),
        destination_cep: maskCep(s("destination_cep")),
        origin_street: s("origin_street"),
        origin_number: s("origin_number"),
        origin_complement: s("origin_complement"),
        origin_district: s("origin_district"),
        destination_street: s("destination_street"),
        destination_number: s("destination_number"),
        destination_complement: s("destination_complement"),
        destination_district: s("destination_district"),
        weight: s("weight"),
        boxes: s("boxes"),
        volume: s("volume"),
        cargo_value: s("cargo_value"),
      }));
      setItems([]);
      setMode("totais");
      setXmlStatus("success");
      setXmlMessage(`NF ${s("nf_number")} lida. Confira os dados e continue.`);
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
      draft.clear();
      navigate({ to: "/cotacoes/resultado", search: { id: res.data.id } });
    },
    onError: (err: Error) => setServerError(err.message),
  });

  const goTo = (next: number) => {
    setDirection(next > step ? 1 : -1);
    setStep(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const advance = () => {
    const errs = validateStep(step, form, items, mode);
    if (Object.keys(errs).length > 0) {
      setAttempted((a) => ({ ...a, [step]: true }));
      // Leva o foco ao primeiro campo com problema.
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(),
      );
      return;
    }
    goTo(step + 1);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step < STEPS.length - 1) return advance();
    setServerError("");
    createMutation.mutate(buildPayload(form, items, mode));
  };

  const setField = (field: keyof FormState, value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const updateItem = (index: number, field: keyof ItemForm, value: string) =>
    setItems((current) => current.map((it, i) => (i === index ? { ...it, [field]: value } : it)));

  const changeMode = (m: CargoMode) => {
    setMode(m);
    if (m === "itens" && items.length === 0) setItems([emptyItem()]);
  };

  const startOver = () => {
    draft.clear();
    setForm(initialForm);
    setItems([]);
    setMode("totais");
    setAttempted({});
    setXmlStatus("idle");
    setXmlMessage(undefined);
    setDraftNotice(null);
    goTo(0);
  };

  const isReview = step === STEPS.length - 1;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Nova cotação"
        subtitle="Compare o frete de todas as transportadoras em três passos."
        actions={
          <Button variant="ghost" asChild>
            <Link to="/cotacoes">Cancelar</Link>
          </Button>
        }
      />

      <AnimatePresence>
        {draftNotice && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: duration.base, ease: ease.out }}
            className="overflow-hidden"
          >
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-info/30 bg-info/5 px-4 py-2.5 text-sm">
              <History className="h-4 w-4 text-info" />
              <span className="flex-1">
                Continuamos de onde você parou (rascunho de{" "}
                {new Date(draftNotice).toLocaleString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                ).
              </span>
              <button
                type="button"
                onClick={startOver}
                className="text-xs font-medium text-primary hover:underline"
              >
                Começar do zero
              </button>
              <button
                type="button"
                onClick={() => setDraftNotice(null)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Ok
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Card className="mb-5 border-border/70 shadow-none">
        <CardContent className="px-4 py-4 sm:px-10">
          <FlowStepper steps={STEPS} current={step} onStepClick={goTo} />
        </CardContent>
      </Card>

      <form onSubmit={submit} noValidate className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <Card
          className={`border-border/70 shadow-none ${isReview ? "lg:col-span-2" : ""} overflow-hidden`}
        >
          <CardContent className="p-5 sm:p-6">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="mb-6 text-lg font-semibold tracking-tight outline-none"
            >
              {STEP_TITLES[step]}
            </h2>

            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={step}
                custom={direction}
                variants={{
                  enter: (d: number) => ({ opacity: 0, x: d * 16 }),
                  center: { opacity: 1, x: 0 },
                  exit: (d: number) => ({ opacity: 0, x: d * -16 }),
                }}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: duration.base, ease: ease.out }}
              >
                {step === 0 && (
                  <StepNota
                    form={form}
                    setField={setField}
                    errors={errors}
                    xml={
                      <XmlDropzone
                        status={xmlStatus}
                        message={xmlMessage}
                        onFile={(f) => parseMutation.mutate(f)}
                      />
                    }
                  />
                )}
                {step === 1 && (
                  <StepCarga
                    form={form}
                    setField={setField}
                    errors={errors}
                    mode={mode}
                    setMode={changeMode}
                    items={items}
                    updateItem={updateItem}
                    addItem={() => setItems((c) => [...c, emptyItem()])}
                    removeItem={(i) => setItems((c) => c.filter((_, j) => j !== i))}
                    totals={totals}
                  />
                )}
                {step === 2 && (
                  <StepRevisao
                    form={form}
                    items={items}
                    mode={mode}
                    totals={totals}
                    goTo={goTo}
                    error={serverError}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </CardContent>

          <div className="flex items-center justify-between gap-2 border-t bg-surface-sunken/60 px-5 py-3 sm:px-6">
            {step > 0 ? (
              <Button type="button" variant="ghost" onClick={() => goTo(step - 1)}>
                <ArrowLeft /> Voltar
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Etapa {step + 1} de {STEPS.length}
              </span>
            )}
            {isReview ? (
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? <Loader2 className="animate-spin" /> : <Search />}
                {createMutation.isPending ? "Consultando transportadoras…" : "Buscar cotações"}
              </Button>
            ) : (
              <Button type="submit">
                Continuar <ArrowRight />
              </Button>
            )}
          </div>
        </Card>

        {!isReview && (
          <aside className="hidden lg:block">
            <div className="sticky top-20">
              <QuoteSummary form={form} totals={totals} mode={mode} itemsCount={items.length} />
            </div>
          </aside>
        )}
      </form>
    </div>
  );
}
