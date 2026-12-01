/** Tipos e formatação do chat de atendimento, compartilhados pelas telas. */

export interface ChatMessage {
  id: string;
  author: "usuario" | "assistente" | "atendente";
  body: string;
  created_at: string;
}

export interface ChatConversation {
  id: string;
  status: "ia" | "humano" | "encerrada";
  user_id: string | null;
  user_name: string | null;
  awaiting_reply: boolean;
  last_message_at: string | null;
  created_at: string;
  last_message?: ChatMessage | null;
  messages?: ChatMessage[];
}

export const statusLabel: Record<ChatConversation["status"], string> = {
  ia: "Com a IA",
  humano: "Com o administrador",
  encerrada: "Encerrada",
};

export const formatTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
