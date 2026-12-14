import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bot, Headset, MessagesSquare, Settings, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FilterChips } from "@/shared/components/molecules/ListToolbar";
import { HexAvatar } from "@/shared/components/atoms/HexAvatar";
import { ChatComposer, ChatThread, SupportChat } from "@/shared/components/organisms/SupportChat";
import { formatTime, statusLabel, type ChatConversation } from "@/lib/support-chat";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/atendimento")({
  head: () => ({ meta: [{ title: "Atendimento · InterlinkedLog" }] }),
  component: AtendimentoPage,
});

type Filter = "humano" | "abertas" | "encerrada";

const statusDot: Record<ChatConversation["status"], string> = {
  ia: "bg-info",
  humano: "bg-warning",
  encerrada: "bg-muted-foreground/50",
};

/**
 * Conversas da empresa: o administrador vê todas, assume, responde e devolve
 * para a IA; o usuário comum vê o próprio histórico.
 */
function Conversations() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const [filter, setFilter] = useState<Filter>(isAdmin ? "humano" : "abertas");
  const [selected, setSelected] = useState<string | null>(null);

  const { data: list, isLoading } = useQuery({
    queryKey: ["support-conversations"],
    queryFn: () =>
      api.get<{ data: ChatConversation[] }>("/support/conversations").then((r) => r.data),
    refetchInterval: 15000,
  });
  const { data: conversation, isLoading: loadingConversation } = useQuery({
    queryKey: ["support-conversation", selected],
    enabled: !!selected,
    queryFn: () =>
      api.get<{ data: ChatConversation }>(`/support/conversations/${selected}`).then((r) => r.data),
    refetchInterval: (q) => (q.state.data?.awaiting_reply ? 2500 : 5000),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["support-conversations"] });
    void queryClient.invalidateQueries({ queryKey: ["support-conversation", selected] });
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
    onSuccess: (_d, status) => {
      refresh();
      toast.success(
        status === "humano"
          ? "Você assumiu a conversa."
          : status === "ia"
            ? "Conversa devolvida à IA."
            : "Conversa encerrada.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const all = list ?? [];
  const match = (c: ChatConversation, f: Filter) =>
    f === "abertas" ? c.status !== "encerrada" : c.status === f;
  const visible = all.filter((c) => match(c, filter));

  return (
    <Card className="overflow-hidden border-border/70 shadow-none">
      <div className="grid min-h-[34rem] md:grid-cols-[22rem_1fr]">
        {/* Lista — no celular some quando uma conversa está aberta. */}
        <div className={cn("flex min-h-0 flex-col border-r", selected && "hidden md:flex")}>
          <div className="border-b p-2">
            <FilterChips
              label="Filtrar conversas"
              value={filter}
              onChange={setFilter}
              options={[
                ...(isAdmin
                  ? [
                      {
                        value: "humano" as const,
                        label: "Esperando",
                        count: all.filter((c) => match(c, "humano")).length,
                      },
                    ]
                  : []),
                {
                  value: "abertas",
                  label: "Abertas",
                  count: all.filter((c) => match(c, "abertas")).length,
                },
                { value: "encerrada", label: "Encerradas" },
              ]}
            />
          </div>
          <div className="max-h-[32rem] flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="space-y-3 p-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 rounded-md" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <EmptyState
                size="compact"
                icon={MessagesSquare}
                title={filter === "humano" ? "Ninguém esperando" : "Nenhuma conversa"}
                description={
                  filter === "humano"
                    ? "Quando alguém pedir um humano no chat, a conversa aparece aqui."
                    : undefined
                }
              />
            ) : (
              <ul>
                {visible.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(c.id)}
                      className={cn(
                        "flex w-full gap-3 border-b px-3 py-3 text-left transition-colors duration-(--dur-fast) hover:bg-primary-subtle/60 focus-visible:bg-primary-subtle focus-visible:outline-none",
                        selected === c.id && "bg-primary-subtle",
                      )}
                    >
                      <HexAvatar name={c.user_name} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">
                            {c.user_name ?? "Usuário removido"}
                          </span>
                          <span className="num shrink-0 text-2xs text-muted-foreground">
                            {formatTime(c.last_message_at)}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {c.last_message?.body ?? ""}
                        </span>
                        <span className="mt-1 flex items-center gap-1.5 text-2xs text-muted-foreground">
                          <span className={cn("h-1.5 w-1.5 rounded-full", statusDot[c.status])} />
                          {statusLabel[c.status]}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Conversa aberta */}
        <div className={cn("flex min-h-0 flex-col", !selected && "hidden md:flex")}>
          {!selected ? (
            <EmptyState
              icon={MessagesSquare}
              title="Escolha uma conversa"
              description="O histórico completo e as ações aparecem aqui."
              className="flex-1"
            />
          ) : loadingConversation || !conversation ? (
            <div className="space-y-3 p-4">
              <Skeleton className="h-10 w-48" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 md:hidden"
                    onClick={() => setSelected(null)}
                    aria-label="Voltar para a lista"
                  >
                    <ArrowLeft />
                  </Button>
                  <div>
                    <p className="text-sm font-medium">
                      {conversation.user_name ?? "Usuário removido"}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span
                        className={cn("h-1.5 w-1.5 rounded-full", statusDot[conversation.status])}
                      />
                      {statusLabel[conversation.status]}
                    </p>
                  </div>
                </div>
                {isAdmin && (
                  <div className="flex gap-1.5">
                    {conversation.status === "ia" && (
                      <Button size="sm" onClick={() => setStatus.mutate("humano")}>
                        <Headset /> Assumir
                      </Button>
                    )}
                    {conversation.status === "humano" && (
                      <Button size="sm" variant="outline" onClick={() => setStatus.mutate("ia")}>
                        <Bot /> Devolver à IA
                      </Button>
                    )}
                    {conversation.status !== "encerrada" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setStatus.mutate("encerrada")}
                      >
                        <XCircle /> Encerrar
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <ChatThread
                className="min-h-[16rem] flex-1"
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
        </div>
      </div>
    </Card>
  );
}

function AtendimentoPage() {
  const { isAdmin } = useAuth();

  return (
    <div>
      <PageHeader
        title="Atendimento"
        subtitle="Chat com IA dentro da plataforma: rastreie, cote e contrate conversando. O administrador assume quando precisa."
        actions={
          isAdmin && (
            <Button asChild variant="ghost" size="sm">
              <Link to="/configuracoes" hash="ia">
                <Settings /> Configurar IA
              </Link>
            </Button>
          )
        }
      />
      <Tabs defaultValue={isAdmin ? "conversas" : "chat"}>
        <TabsList>
          <TabsTrigger value="chat">Chat</TabsTrigger>
          <TabsTrigger value="conversas">{isAdmin ? "Conversas" : "Histórico"}</TabsTrigger>
        </TabsList>
        <TabsContent value="chat" className="mt-4">
          <Card className="overflow-hidden border-border/70 shadow-none">
            <SupportChat className="h-[34rem]" />
          </Card>
        </TabsContent>
        <TabsContent value="conversas" className="mt-4">
          <Conversations />
        </TabsContent>
      </Tabs>
    </div>
  );
}
