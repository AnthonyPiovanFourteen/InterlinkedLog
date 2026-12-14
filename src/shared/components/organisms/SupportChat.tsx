import { Fragment, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Headset, MessageSquarePlus, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  chatSegments,
  formatTime,
  type ChatConversation,
  type ChatMessage,
} from "@/lib/support-chat";

/** Destaques viram <strong>; o resto é texto puro (nada de HTML vindo da IA). */
function ChatText({ text }: { text: string }) {
  return (
    <>
      {chatSegments(text).map((part, i) =>
        part.bold ? <strong key={i}>{part.text}</strong> : <Fragment key={i}>{part.text}</Fragment>,
      )}
    </>
  );
}

/**
 * Mensagens de uma conversa. "mine" diz de que lado fica quem está olhando:
 * no chat do usuário, as mensagens dele à direita; na caixa do administrador,
 * as respostas (IA e atendente) à direita.
 */
export function ChatThread({
  messages,
  typing,
  mine,
  className,
}: {
  messages: ChatMessage[];
  typing: boolean;
  mine: "usuario" | "equipe";
  className?: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  // Corpo em bloco: no Chrome recente scrollIntoView() devolve uma Promise, e
  // o React chamaria o valor retornado como limpeza do efeito.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, typing]);

  return (
    <div className={cn("flex flex-col gap-2 overflow-y-auto p-4", className)}>
      {messages.length === 0 && !typing && (
        <div className="text-muted-foreground m-auto max-w-xs space-y-2 text-center text-sm">
          <Sparkles className="text-primary mx-auto h-5 w-5" />
          <p>Pergunte em linguagem natural sobre seus fretes. Por exemplo:</p>
          <p className="text-xs">
            &quot;onde está a NF 000001?&quot; · &quot;o que está em trânsito?&quot; · &quot;cotar
            30 kg de 17500-000 para 86020-000, nota de R$ 2.500&quot;
          </p>
        </div>
      )}
      {messages.map((m) => {
        const fromUser = m.author === "usuario";
        const right = mine === "usuario" ? fromUser : !fromUser;
        return (
          <div key={m.id} className={cn("flex", right ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm",
                fromUser && "bg-muted",
                m.author === "assistente" && "bg-primary/10",
                m.author === "atendente" && "bg-success/15",
              )}
            >
              {!fromUser && (
                <p className="text-muted-foreground mb-0.5 flex items-center gap-1 text-[11px] font-medium">
                  {m.author === "assistente" ? (
                    <Bot className="h-3 w-3" />
                  ) : (
                    <Headset className="h-3 w-3" />
                  )}
                  {m.author === "assistente" ? "Assistente" : "Administrador"}
                </p>
              )}
              {/* O que o usuário digitou aparece como digitou; só a resposta é formatada. */}
              {fromUser ? m.body : <ChatText text={m.body} />}
              <p className="text-muted-foreground mt-1 text-right text-[10px]">
                {formatTime(m.created_at)}
              </p>
            </div>
          </div>
        );
      })}
      {typing && (
        <div className={cn("flex", mine === "usuario" ? "justify-start" : "justify-end")}>
          <div className="bg-primary/10 text-muted-foreground rounded-lg px-3 py-2 text-xs">
            Assistente digitando…
          </div>
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

export function ChatComposer({
  placeholder,
  disabled,
  maxLength = 2000,
  onSend,
}: {
  placeholder: string;
  disabled?: boolean;
  maxLength?: number;
  /** Rejeitada (limite, validação, rede): o texto fica para o usuário reenviar. */
  onSend: (text: string) => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim() || disabled) return;
    onSend(text.trim()).then(
      () => setText(""),
      () => {},
    );
  };
  return (
    <div className="flex gap-2 border-t p-3">
      <Textarea
        value={text}
        rows={2}
        maxLength={maxLength}
        placeholder={placeholder}
        className="min-h-0 resize-none"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      <Button
        onClick={send}
        disabled={disabled || !text.trim()}
        className="self-end"
        aria-label="Enviar"
      >
        <Send className="h-4 w-4" />
      </Button>
    </div>
  );
}

/**
 * Chat do usuário logado com o assistente. Enquanto a IA pensa, consulta a
 * conversa a cada 2,5 s; com o administrador, a cada 5 s (para a resposta dele
 * aparecer sem recarregar).
 */
export function SupportChat({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const { data: conversation } = useQuery({
    queryKey: ["support-chat"],
    queryFn: () => api.get<{ data: ChatConversation | null }>("/support/chat").then((r) => r.data),
    refetchInterval: (q) => {
      const c = q.state.data;
      // Também enquanto a última mensagem for do usuário e a conversa estiver
      // com a IA: a resposta está a caminho, mesmo que o "digitando" tenha
      // caído numa corrida entre duas respostas.
      const waiting =
        c?.awaiting_reply ||
        (c?.status === "ia" && c.messages?.[c.messages.length - 1]?.author === "usuario");
      return waiting ? 2500 : c?.status === "humano" ? 5000 : false;
    },
  });

  const send = useMutation({
    mutationFn: (message: string) =>
      api.post<{ data: ChatConversation }>("/support/chat", { message }).then((r) => r.data),
    onSuccess: (c) => queryClient.setQueryData(["support-chat"], c),
    onError: (e: Error) => toast.error(e.message),
  });
  const startOver = useMutation({
    mutationFn: () => api.post("/support/chat/new"),
    onSuccess: () => {
      queryClient.setQueryData(["support-chat"], null);
      queryClient.invalidateQueries({ queryKey: ["support-conversations"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
        <p className="text-muted-foreground text-xs">
          {conversation?.status === "humano"
            ? "O administrador da empresa vai responder por aqui."
            : "Respostas com os dados da sua empresa."}
        </p>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 shrink-0 text-xs"
          disabled={!conversation || startOver.isPending}
          onClick={() => startOver.mutate()}
        >
          <MessageSquarePlus className="mr-1 h-3.5 w-3.5" /> Nova conversa
        </Button>
      </div>
      <ChatThread
        className="min-h-0 flex-1"
        messages={conversation?.messages ?? []}
        typing={send.isPending || !!conversation?.awaiting_reply}
        mine="usuario"
      />
      <ChatComposer
        placeholder="Escreva sua pergunta (Enter envia)"
        disabled={send.isPending}
        onSend={(text) => send.mutateAsync(text)}
      />
    </div>
  );
}

/** Botão no topo de qualquer tela: abre o chat numa gaveta lateral. */
export function ChatLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
          <Bot className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Assistente</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b px-4 py-3 text-left">
          <SheetTitle className="flex items-center gap-2 text-base">
            <Bot className="h-4 w-4" /> Assistente de fretes
          </SheetTitle>
          <SheetDescription className="text-xs">
            Rastreie entregas, cote e contrate fretes conversando.
          </SheetDescription>
        </SheetHeader>
        {/* Monta só aberto: fechado, não consulta a API. */}
        {open && <SupportChat className="min-h-0 flex-1" />}
      </SheetContent>
    </Sheet>
  );
}
