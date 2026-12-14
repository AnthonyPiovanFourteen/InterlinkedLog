import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Copy, Headset, KeyRound, Mail, Sparkles, Webhook } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { ChatComposer, ChatThread, SupportChat } from "@/shared/components/organisms/SupportChat";
import { formatTime, statusLabel, type ChatConversation } from "@/lib/support-chat";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { notificationTypeLabels } from "@/lib/notifications";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/atendimento")({
  head: () => ({ meta: [{ title: "Atendimento · InterlinkedLog" }] }),
  component: AtendimentoPage,
});

interface Settings {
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

const defaultNotificationPrefs: NotificationChannelPrefs = {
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

/**
 * Conversas da empresa: o administrador vê todas, assume, responde e devolve
 * para a IA; o usuário comum vê o próprio histórico.
 */
function Conversations() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const [filter, setFilter] = useState<"abertas" | "humano" | "encerrada">(
    isAdmin ? "humano" : "abertas",
  );
  const [selected, setSelected] = useState<string | null>(null);

  const { data: list } = useQuery({
    queryKey: ["support-conversations"],
    queryFn: () =>
      api.get<{ data: ChatConversation[] }>("/support/conversations").then((r) => r.data),
    refetchInterval: 15000,
  });
  const { data: conversation } = useQuery({
    queryKey: ["support-conversation", selected],
    enabled: !!selected,
    queryFn: () =>
      api.get<{ data: ChatConversation }>(`/support/conversations/${selected}`).then((r) => r.data),
    refetchInterval: (q) => (q.state.data?.awaiting_reply ? 2500 : 5000),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["support-conversations"] });
    queryClient.invalidateQueries({ queryKey: ["support-conversation", selected] });
  };
  const reply = useMutation({
    mutationFn: (message: string) =>
      api.post(`/support/conversations/${selected}/reply`, { message }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const setStatus = useMutation({
    mutationFn: (status: ChatConversation["status"]) =>
      api.patch(`/support/conversations/${selected}`, { status }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const visible = (list ?? []).filter((c) =>
    filter === "abertas" ? c.status !== "encerrada" : c.status === filter,
  );
  const waitingAdmin = (list ?? []).filter((c) => c.status === "humano").length;

  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <Card className="border-border/70 shadow-none">
        <CardContent className="p-0">
          <div className="flex gap-1 border-b p-2">
            {(
              [
                ["humano", `Aguardando admin${waitingAdmin ? ` (${waitingAdmin})` : ""}`],
                ["abertas", "Abertas"],
                ["encerrada", "Encerradas"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={filter === key ? "secondary" : "ghost"}
                className="h-7 text-xs"
                onClick={() => setFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="max-h-[32rem] overflow-y-auto">
            {visible.length === 0 && (
              <p className="text-muted-foreground p-6 text-center text-sm">Nenhuma conversa.</p>
            )}
            {visible.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c.id)}
                className={cn(
                  "hover:bg-muted/50 w-full border-b px-3 py-2.5 text-left last:border-0",
                  selected === c.id && "bg-muted",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">
                    {c.user_name ?? "Usuário removido"}
                  </span>
                  <span className="text-muted-foreground shrink-0 text-[10px]">
                    {formatTime(c.last_message_at)}
                  </span>
                </div>
                <p className="text-muted-foreground mt-0.5 truncate text-xs">
                  {c.last_message?.body ?? ""}
                </p>
                <Badge
                  variant={c.status === "humano" ? "default" : "secondary"}
                  className="mt-1 h-4 px-1 text-[10px]"
                >
                  {statusLabel[c.status]}
                </Badge>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none">
        {!conversation ? (
          <CardContent className="text-muted-foreground flex min-h-[20rem] items-center justify-center text-sm">
            Selecione uma conversa.
          </CardContent>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div>
                <p className="text-sm font-medium">
                  {conversation.user_name ?? "Usuário removido"}
                </p>
                <p className="text-muted-foreground text-xs">
                  Chat da plataforma · {statusLabel[conversation.status]}
                </p>
              </div>
              {isAdmin && (
                <div className="flex gap-1.5">
                  {conversation.status === "ia" && (
                    <Button size="sm" variant="outline" onClick={() => setStatus.mutate("humano")}>
                      <Headset className="mr-1 h-3.5 w-3.5" /> Assumir
                    </Button>
                  )}
                  {conversation.status === "humano" && (
                    <Button size="sm" variant="outline" onClick={() => setStatus.mutate("ia")}>
                      <Bot className="mr-1 h-3.5 w-3.5" /> Devolver à IA
                    </Button>
                  )}
                  {conversation.status !== "encerrada" && (
                    <Button size="sm" variant="ghost" onClick={() => setStatus.mutate("encerrada")}>
                      Encerrar
                    </Button>
                  )}
                </div>
              )}
            </div>
            <ChatThread
              className="max-h-[28rem] min-h-[16rem]"
              messages={conversation.messages ?? []}
              typing={conversation.awaiting_reply}
              mine="equipe"
            />
            {isAdmin && conversation.status !== "encerrada" && (
              <ChatComposer
                placeholder="Responder como administrador (a conversa passa para você)"
                maxLength={4000}
                disabled={reply.isPending}
                onSend={(text) => reply.mutateAsync(text)}
              />
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function CopyField({ value }: { value: string }) {
  return (
    <div className="flex gap-2">
      <Input value={value} readOnly className="font-mono text-xs" />
      <Button
        variant="outline"
        size="icon"
        aria-label="Copiar"
        onClick={() => {
          navigator.clipboard?.writeText(value);
          toast.success("Copiado");
        }}
      >
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  );
}

function Configuration({ settings }: { settings: Settings }) {
  const queryClient = useQueryClient();
  const [webhookUrl, setWebhookUrl] = useState(settings.webhook.url ?? "");
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [inbound, setInbound] = useState<{ token: string; url: string } | null>(null);
  const [notificationEmail, setNotificationEmail] = useState("");
  const [validityDays, setValidityDays] = useState(7);
  const companySettings = useQuery({
    queryKey: ["company-settings"],
    queryFn: () =>
      api
        .get<{ data: { quotation_validity_days: number } }>("/company/settings")
        .then((r) => r.data),
  });
  useEffect(() => {
    if (companySettings.data) setValidityDays(companySettings.data.quotation_validity_days);
  }, [companySettings.data]);
  const [prefs, setPrefs] = useState<NotificationChannelPrefs>(defaultNotificationPrefs);
  const emailSettings = useQuery({
    queryKey: ["notification-settings"],
    queryFn: () =>
      api.get<{ data: NotificationSettings }>("/notifications/settings").then((r) => r.data),
  });
  useEffect(() => {
    if (!emailSettings.data) return;
    setNotificationEmail(emailSettings.data.notification_email ?? "");
    setPrefs({ ...defaultNotificationPrefs, ...emailSettings.data.preferences });
  }, [emailSettings.data]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.put<{ data: Settings }>("/support/settings", body).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(["support-settings"], data);
      // O segredo inteiro só vem na resposta em que foi gerado.
      if (data.webhook.secret && !data.webhook.secret.endsWith("…"))
        setNewSecret(data.webhook.secret);
      toast.success("Configuração salva.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const testWebhook = useMutation({
    mutationFn: () =>
      api
        .post<{ data: { ok: boolean; status: number } }>("/support/settings/webhook-test")
        .then((r) => r.data),
    onSuccess: (r) =>
      r.ok
        ? toast.success(`Webhook respondeu ${r.status}`)
        : toast.error(r.status ? `Webhook respondeu ${r.status}` : "Sem resposta do webhook"),
    onError: (e: Error) => toast.error(e.message),
  });
  const generateInbound = useMutation({
    mutationFn: () =>
      api
        .post<{ data: { token: string; url: string } }>("/tracking/webhook-token")
        .then((r) => r.data),
    onSuccess: (data) => {
      setInbound(data);
      toast.success("Token de entrada gerado. Copie agora: ele não aparece de novo.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const saveValidity = useMutation({
    mutationFn: () =>
      api
        .put<{ data: { quotation_validity_days: number } }>("/company/settings", {
          quotation_validity_days: validityDays,
        })
        .then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(["company-settings"], data);
      toast.success("Validade da cotação salva.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const saveEmail = useMutation({
    mutationFn: () =>
      api
        .put<{ data: NotificationSettings }>("/notifications/settings", {
          notification_email: notificationEmail.trim() || null,
          preferences: prefs,
        })
        .then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(["notification-settings"], data);
      setNotificationEmail(data.notification_email ?? "");
      setPrefs(data.preferences);
      toast.success("Preferências de notificação salvas.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const togglePref = (type: NotificationType, checked: boolean) => {
    setPrefs((current) => ({
      ...current,
      [type]: { ...current[type], email: checked },
    }));
  };
  const testAi = useMutation({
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

  const { assistant } = settings;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="border-border/70 shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4" /> IA do chat
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {assistant.engine === "ia" ? (
            <p>
              Respondendo com <strong>{assistant.model}</strong> via{" "}
              <strong>{providerLabel[assistant.provider ?? ""] ?? assistant.provider}</strong>
              {assistant.fallback_provider ? (
                <>
                  {" "}
                  · reserva:{" "}
                  <strong>
                    {providerLabel[assistant.fallback_provider] ?? assistant.fallback_provider}
                  </strong>
                </>
              ) : null}
              .
            </p>
          ) : (
            <p>
              Sem chave de IA no servidor: o chat responde <strong>por regras</strong> (rastrear,
              cotar, contratar e chamar o administrador por palavras-chave).
            </p>
          )}
          <p className="text-muted-foreground text-xs leading-relaxed">
            A chave fica só no servidor, nas variáveis <code>LLM_PROVIDER</code> e{" "}
            <code>LLM_API_KEY</code> (OpenRouter ou Google AI Studio, ambos com plano gratuito). A
            reserva opcional usa <code>LLM_FALLBACK_PROVIDER</code> e{" "}
            <code>LLM_FALLBACK_API_KEY</code>: se o principal falhar, ela responde antes de o chat
            cair nas regras. O usuário nunca fica sem resposta.
          </p>
          <Button variant="outline" onClick={() => testAi.mutate()} disabled={testAi.isPending}>
            {testAi.isPending ? "Testando…" : "Testar IA"}
          </Button>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Webhook className="h-4 w-4" /> Integração sistêmica (webhook)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-xs leading-relaxed">
            Para empresas com sistema próprio (ERP/CRM): cada contratação e cada atualização de
            rastreio é enviada por POST para a URL abaixo.
          </p>
          <div className="space-y-1.5">
            <Label>URL do sistema da empresa</Label>
            <Input
              value={webhookUrl}
              placeholder="https://erp.suaempresa.com.br/interlinkedlog"
              onChange={(e) => setWebhookUrl(e.target.value)}
            />
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Eventos: {settings.webhook.events.join(", ")}. Cada POST leva o cabeçalho{" "}
            <code>X-InterlinkedLog-Signature: sha256=…</code> (HMAC do corpo com o segredo).
          </p>
          {newSecret ? (
            <div className="space-y-1.5">
              <Label>Segredo (guarde agora: não aparece de novo)</Label>
              <CopyField value={newSecret} />
            </div>
          ) : (
            settings.webhook.secret && (
              <p className="text-muted-foreground text-xs">
                Segredo: <code>{settings.webhook.secret}</code>
              </p>
            )
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={save.isPending}
              onClick={() => save.mutate({ webhook_url: webhookUrl || null })}
            >
              Salvar webhook
            </Button>
            {settings.webhook.configured && (
              <>
                <Button
                  variant="outline"
                  onClick={() => testWebhook.mutate()}
                  disabled={testWebhook.isPending}
                >
                  Enviar teste
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    save.mutate({ webhook_url: webhookUrl, regenerate_webhook_secret: true })
                  }
                >
                  Gerar novo segredo
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none lg:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4" /> Cotações
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="quotation-validity">Validade da cotação (dias)</Label>
            <Input
              id="quotation-validity"
              type="number"
              min={1}
              max={90}
              className="w-32"
              value={validityDays}
              onChange={(e) => setValidityDays(Number(e.target.value))}
            />
          </div>
          <Button disabled={saveValidity.isPending} onClick={() => saveValidity.mutate()}>
            {saveValidity.isPending ? "Salvando..." : "Salvar validade"}
          </Button>
          <p className="text-muted-foreground w-full text-xs">
            Novas cotações passam a vencer nesse prazo. Cotações já criadas mantêm a validade
            original.
          </p>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none lg:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4" /> Notificações
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground text-xs leading-relaxed">
            O sino mostra todos os eventos. Escolha abaixo quais também vão por e-mail; deixe o
            campo vazio para desligar o canal externo.
          </p>
          <div className="space-y-1.5">
            <Label>E-mails dos alertas (separados por vírgula)</Label>
            <Input
              type="text"
              value={notificationEmail}
              placeholder="operacao@suaempresa.com.br, financeiro@suaempresa.com.br"
              onChange={(e) => setNotificationEmail(e.target.value)}
            />
          </div>
          <div className="overflow-hidden rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Tipo</th>
                  <th className="px-3 py-2 text-center font-medium">E-mail</th>
                </tr>
              </thead>
              <tbody>
                {notificationTypes.map((type) => (
                  <tr key={type} className="border-t border-border">
                    <td className="px-3 py-2">{notificationTypeLabels[type]}</td>
                    <td className="px-3 py-2 text-center">
                      <Checkbox
                        checked={prefs[type].email}
                        onCheckedChange={(value) => togglePref(type, value === true)}
                        aria-label={`${notificationTypeLabels[type]} por e-mail`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button disabled={saveEmail.isPending} onClick={() => saveEmail.mutate()}>
            {saveEmail.isPending ? "Salvando..." : "Salvar notificações"}
          </Button>
          <p className="text-muted-foreground text-xs">
            O e-mail usa o SMTP do servidor (<code>MAIL_*</code>) e passa pelo worker.
          </p>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none lg:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" /> Webhook de entrada (rastreio)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-xs leading-relaxed">
            Para a transportadora ou o ERP empurrar ocorrências para o InterlinkedLog. O token é por
            empresa; gerar outro invalida o anterior. Use sempre HTTPS.
          </p>
          <Button
            variant="outline"
            onClick={() => generateInbound.mutate()}
            disabled={generateInbound.isPending}
          >
            {generateInbound.isPending ? "Gerando..." : "Gerar token de entrada"}
          </Button>
          {inbound ? (
            <>
              <div className="space-y-1.5">
                <Label>URL de recebimento</Label>
                <CopyField value={inbound.url} />
              </div>
              <div className="space-y-1.5">
                <Label>Token (guarde agora: não aparece de novo)</Label>
                <CopyField value={inbound.token} />
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              A URL é <code>/api/v1/tracking/webhook</code>; o token vai no cabeçalho{" "}
              <code>X-Webhook-Token</code>.
            </p>
          )}
          <pre className="overflow-x-auto rounded-md bg-muted/40 p-3 text-[10px] leading-relaxed">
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
          <p className="text-muted-foreground text-xs">
            O <code>external_id</code> evita duplicar o evento. Também é possível localizar a
            contratação por <code>document_number</code>, <code>nf_number</code> ou{" "}
            <code>cte_number</code>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function AtendimentoPage() {
  const { isAdmin } = useAuth();
  const { data: settings } = useQuery({
    queryKey: ["support-settings"],
    queryFn: () => api.get<{ data: Settings }>("/support/settings").then((r) => r.data),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Atendimento"
        subtitle="Chat com IA dentro da plataforma: rastreio, cotação e contratação conversando, com o administrador assumindo quando precisa."
      />
      <Tabs defaultValue="chat">
        <TabsList>
          <TabsTrigger value="chat">Chat</TabsTrigger>
          <TabsTrigger value="conversas">{isAdmin ? "Conversas" : "Histórico"}</TabsTrigger>
          {isAdmin && <TabsTrigger value="configuracao">Configuração</TabsTrigger>}
        </TabsList>
        <TabsContent value="chat" className="mt-4">
          <Card className="border-border/70 shadow-none">
            <SupportChat className="h-[34rem]" />
          </Card>
        </TabsContent>
        <TabsContent value="conversas" className="mt-4">
          <Conversations />
        </TabsContent>
        {isAdmin && settings && (
          <TabsContent value="configuracao" className="mt-4">
            <Configuration settings={settings} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
