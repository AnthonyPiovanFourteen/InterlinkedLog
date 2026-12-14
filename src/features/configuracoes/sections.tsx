import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { notificationTypeLabels } from "@/lib/notifications";
import { CopyButton } from "@/shared/components/atoms/CopyButton";
import { Field } from "@/shared/components/molecules/Field";

/* ------------------------------------------------------------------ tipos */

export interface SupportSettings {
  assistant: {
    engine: "ia" | "regras";
    provider: string | null;
    model: string | null;
    fallback_provider: string | null;
  };
  webhook: { url: string | null; configured: boolean; secret: string | null; events: string[] };
}

type NotificationType = "RASTREIO" | "ENTREGA" | "ATRASO" | "POD";
type NotificationChannelPrefs = Record<NotificationType, { in_app: boolean; email: boolean }>;

const notificationTypes: NotificationType[] = ["RASTREIO", "ENTREGA", "ATRASO", "POD"];

const defaultPrefs: NotificationChannelPrefs = {
  RASTREIO: { in_app: true, email: true },
  ENTREGA: { in_app: true, email: true },
  ATRASO: { in_app: true, email: true },
  POD: { in_app: true, email: true },
};

interface NotificationSettings {
  notification_email: string | null;
  preferences: NotificationChannelPrefs;
}

const providerLabel: Record<string, string> = {
  openrouter: "OpenRouter",
  gemini: "Google AI Studio",
  custom: "API compatível com OpenAI",
};

/* --------------------------------------------------------------- moldura */

export function SettingsSection({
  id,
  icon: Icon,
  title,
  description,
  children,
  footer,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-20 border-border/70 shadow-none">
      <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,15rem)_1fr] md:p-6">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Icon className="h-4 w-4 text-primary" /> {title}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
        </div>
        <div className="min-w-0 space-y-4">{children}</div>
      </div>
      {footer && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-surface-sunken/60 px-5 py-3 md:px-6">
          {footer}
        </div>
      )}
    </Card>
  );
}

function Secret({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-warning/40 bg-warning/10 p-3">
      <p className="text-xs font-medium">{label}</p>
      <p className="text-2xs text-muted-foreground">Copie agora: ele não aparece de novo.</p>
      <div className="mt-2 flex items-center gap-2 rounded-md border bg-background px-2 py-1.5">
        <code className="min-w-0 flex-1 break-all text-xs">{value}</code>
        <CopyButton value={value} />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- cotações */

export function QuotationSection({ icon }: { icon: LucideIcon }) {
  const queryClient = useQueryClient();
  const [days, setDays] = useState(7);
  const settings = useQuery({
    queryKey: ["company-settings"],
    queryFn: () =>
      api
        .get<{ data: { quotation_validity_days: number } }>("/company/settings")
        .then((r) => r.data),
  });
  useEffect(() => {
    if (settings.data) setDays(settings.data.quotation_validity_days);
  }, [settings.data]);

  const save = useMutation({
    mutationFn: () =>
      api
        .put<{ data: { quotation_validity_days: number } }>("/company/settings", {
          quotation_validity_days: days,
        })
        .then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(["company-settings"], data);
      toast.success("Validade da cotação salva.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const invalid = !(days >= 1 && days <= 90);
  const unchanged = settings.data?.quotation_validity_days === days;

  return (
    <SettingsSection
      id="cotacoes"
      icon={icon}
      title="Cotações"
      description="Quanto tempo uma cotação vale antes de precisar ser refeita. Cotações já criadas mantêm a validade original."
      footer={
        <Button onClick={() => save.mutate()} disabled={save.isPending || invalid || unchanged}>
          {save.isPending && <Loader2 className="animate-spin" />}
          Salvar
        </Button>
      }
    >
      {settings.isLoading ? (
        <Skeleton className="h-16 w-40" />
      ) : (
        <Field
          label="Validade (dias)"
          error={invalid ? "Entre 1 e 90 dias." : undefined}
          hint="Entre 1 e 90."
        >
          <Input
            type="number"
            min={1}
            max={90}
            className="w-32"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          />
        </Field>
      )}
    </SettingsSection>
  );
}

/* ---------------------------------------------------------- notificações */

export function NotificationsSection({ icon }: { icon: LucideIcon }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [prefs, setPrefs] = useState<NotificationChannelPrefs>(defaultPrefs);
  const settings = useQuery({
    queryKey: ["notification-settings"],
    queryFn: () =>
      api.get<{ data: NotificationSettings }>("/notifications/settings").then((r) => r.data),
  });
  useEffect(() => {
    if (!settings.data) return;
    setEmail(settings.data.notification_email ?? "");
    setPrefs({ ...defaultPrefs, ...settings.data.preferences });
  }, [settings.data]);

  const save = useMutation({
    mutationFn: () =>
      api
        .put<{ data: NotificationSettings }>("/notifications/settings", {
          notification_email: email.trim() || null,
          preferences: prefs,
        })
        .then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(["notification-settings"], data);
      setEmail(data.notification_email ?? "");
      setPrefs(data.preferences);
      toast.success("Preferências de notificação salvas.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <SettingsSection
      id="notificacoes"
      icon={icon}
      title="Notificações"
      description="O sino mostra todos os eventos. Escolha quais também vão por e-mail (via SMTP do servidor)."
      footer={
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" />}
          Salvar
        </Button>
      }
    >
      <Field
        label="E-mails dos alertas"
        hint="Separe por vírgula. Vazio desliga o envio por e-mail."
      >
        <Input
          value={email}
          placeholder="operacao@suaempresa.com.br, financeiro@suaempresa.com.br"
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <ul className="divide-y rounded-lg border">
        {notificationTypes.map((type) => (
          <li key={type} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <label htmlFor={`notif-${type}`} className="text-sm">
              {notificationTypeLabels[type]}
              <span className="block text-2xs text-muted-foreground">
                {prefs[type].email && email.trim() ? "No sino e por e-mail" : "Só no sino"}
              </span>
            </label>
            <Switch
              id={`notif-${type}`}
              checked={prefs[type].email}
              onCheckedChange={(v) => setPrefs((p) => ({ ...p, [type]: { ...p[type], email: v } }))}
              aria-label={`${notificationTypeLabels[type]} por e-mail`}
            />
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

/* ----------------------------------------------------------------- IA */

export function AssistantSection({
  icon,
  settings,
}: {
  icon: LucideIcon;
  settings: SupportSettings;
}) {
  const { assistant } = settings;
  const test = useMutation({
    mutationFn: () =>
      api
        .post<{
          data: { ok: boolean; message: string; latency_ms: number };
        }>("/support/settings/ai-test")
        .then((r) => r.data),
    onSuccess: (r) =>
      r.ok
        ? toast.success(`${r.message} em ${(r.latency_ms / 1000).toFixed(1)} s`)
        : toast.error(r.message),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <SettingsSection
      id="ia"
      icon={icon}
      title="IA do chat"
      description="Quem responde no chat da plataforma. A chave fica só no servidor."
      footer={
        <Button variant="outline" onClick={() => test.mutate()} disabled={test.isPending}>
          {test.isPending && <Loader2 className="animate-spin" />}
          Testar IA
        </Button>
      }
    >
      <div className="rounded-lg border bg-surface-sunken/60 px-3 py-2.5 text-sm">
        {assistant.engine === "ia" ? (
          <>
            Respondendo com <strong>{assistant.model}</strong> via{" "}
            <strong>{providerLabel[assistant.provider ?? ""] ?? assistant.provider}</strong>
            {assistant.fallback_provider && (
              <>
                {" "}
                · reserva:{" "}
                <strong>
                  {providerLabel[assistant.fallback_provider] ?? assistant.fallback_provider}
                </strong>
              </>
            )}
            .
          </>
        ) : (
          <>
            Sem chave de IA no servidor: o chat responde <strong>por regras</strong> (rastrear,
            cotar, contratar e chamar o administrador por palavras-chave).
          </>
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Configure em <code>LLM_PROVIDER</code> e <code>LLM_API_KEY</code> (OpenRouter ou Google AI
        Studio). A reserva opcional usa <code>LLM_FALLBACK_PROVIDER</code> e{" "}
        <code>LLM_FALLBACK_API_KEY</code>: se o principal falhar, ela responde antes de o chat cair
        nas regras.
      </p>
    </SettingsSection>
  );
}

/* --------------------------------------------------------- webhook saída */

export function OutboundWebhookSection({
  icon,
  settings,
}: {
  icon: LucideIcon;
  settings: SupportSettings;
}) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(settings.webhook.url ?? "");
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [confirmRegen, setConfirmRegen] = useState(false);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.put<{ data: SupportSettings }>("/support/settings", body).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(["support-settings"], data);
      // O segredo inteiro só vem na resposta em que foi gerado.
      if (data.webhook.secret && !data.webhook.secret.endsWith("…"))
        setNewSecret(data.webhook.secret);
      toast.success("Webhook salvo.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const test = useMutation({
    mutationFn: () =>
      api
        .post<{ data: { ok: boolean; status: number } }>("/support/settings/webhook-test")
        .then((r) => r.data),
    onSuccess: (r) =>
      r.ok
        ? toast.success(`O sistema respondeu ${r.status}.`)
        : toast.error(r.status ? `O sistema respondeu ${r.status}.` : "Sem resposta do webhook."),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <SettingsSection
      id="webhook-saida"
      icon={icon}
      title="Webhook de saída"
      description="Para empresas com ERP/CRM: cada contratação e atualização de rastreio é enviada por POST para o seu sistema."
      footer={
        <>
          {settings.webhook.configured && (
            <>
              <Button variant="ghost" className="mr-auto" onClick={() => setConfirmRegen(true)}>
                Gerar novo segredo
              </Button>
              <Button variant="outline" onClick={() => test.mutate()} disabled={test.isPending}>
                {test.isPending && <Loader2 className="animate-spin" />}
                Enviar teste
              </Button>
            </>
          )}
          <Button
            onClick={() => save.mutate({ webhook_url: url || null })}
            disabled={save.isPending || url === (settings.webhook.url ?? "")}
          >
            {save.isPending && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </>
      }
    >
      <Field
        label="URL do sistema da empresa"
        hint={`Eventos: ${settings.webhook.events.join(", ")}.`}
      >
        <Input
          type="url"
          value={url}
          placeholder="https://erp.suaempresa.com.br/interlinkedlog"
          onChange={(e) => setUrl(e.target.value)}
        />
      </Field>
      {newSecret ? (
        <Secret label="Segredo de assinatura" value={newSecret} />
      ) : (
        settings.webhook.secret && (
          <p className="text-xs text-muted-foreground">
            Segredo: <code>{settings.webhook.secret}</code>
          </p>
        )
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        Cada POST leva o cabeçalho <code>X-InterlinkedLog-Signature: sha256=…</code> (HMAC do corpo
        com o segredo).
      </p>

      <AlertDialog open={confirmRegen} onOpenChange={setConfirmRegen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Gerar um novo segredo?</AlertDialogTitle>
            <AlertDialogDescription>
              O segredo atual deixa de valer na hora. O seu sistema vai rejeitar os próximos envios
              até ser atualizado com o novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter o atual</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => save.mutate({ webhook_url: url, regenerate_webhook_secret: true })}
            >
              Gerar novo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}

/* -------------------------------------------------------- webhook entrada */

export function InboundWebhookSection({ icon }: { icon: LucideIcon }) {
  const [inbound, setInbound] = useState<{ token: string; url: string } | null>(null);
  const [confirm, setConfirm] = useState(false);

  const generate = useMutation({
    mutationFn: () =>
      api
        .post<{ data: { token: string; url: string } }>("/tracking/webhook-token")
        .then((r) => r.data),
    onSuccess: (data) => {
      setInbound(data);
      toast.success("Token gerado. Copie agora: ele não aparece de novo.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <SettingsSection
      id="webhook-entrada"
      icon={icon}
      title="Webhook de entrada"
      description="Para a transportadora ou o ERP enviar ocorrências de rastreio para cá. Um token por empresa."
      footer={
        <Button variant="outline" onClick={() => setConfirm(true)} disabled={generate.isPending}>
          {generate.isPending && <Loader2 className="animate-spin" />}
          Gerar token de entrada
        </Button>
      }
    >
      {inbound ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-md border px-2 py-1.5">
            <code className="min-w-0 flex-1 break-all text-xs">{inbound.url}</code>
            <CopyButton value={inbound.url} label="Copiar URL" />
          </div>
          <Secret label="Token" value={inbound.token} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Envie para <code>/api/v1/tracking/webhook</code> com o token no cabeçalho{" "}
          <code>X-Webhook-Token</code>.
        </p>
      )}
      <pre className="overflow-x-auto rounded-md bg-surface-sunken p-3 text-2xs leading-relaxed">
        {`POST /api/v1/tracking/webhook
X-Webhook-Token: <token>

{
  "contract_id": "uuid",
  "events": [{
    "title": "Entregue",
    "date": "2026-12-13",
    "time": "10:30",
    "observation": "opcional",
    "external_id": "evt-1"
  }]
}`}
      </pre>
      <p className="text-xs text-muted-foreground">
        O <code>external_id</code> evita duplicar o evento. Também dá para localizar a contratação
        por <code>document_number</code>, <code>nf_number</code> ou <code>cte_number</code>.
      </p>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Gerar um novo token de entrada?</AlertDialogTitle>
            <AlertDialogDescription>
              O token anterior (se houver) para de funcionar na hora. Quem envia rastreio para cá
              precisará do novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => generate.mutate()}>Gerar token</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
