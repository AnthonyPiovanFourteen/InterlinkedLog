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

/** Destaque colado nos asteriscos: *x*, **x** e ***x***. "2 * 3" não é destaque. */
const EMPHASIS = /(\*{1,3})([^*\s](?:[^*\n]*[^*\s])?)\1/g;
/** Marcador (área de uso privado) que segura o lugar de um trecho entre crases. */
const CODE = "\uE000";

/**
 * Divide a resposta da IA em trechos normais e em destaque. Os modelos usam
 * Markdown: aceita um, dois ou três asteriscos, tira crases e cercas de bloco
 * de código (o conteúdo fica literal, sem destaque dentro) e troca o "* " de
 * lista por hífen. Nada vira HTML: o texto da IA é sempre texto puro.
 */
export function chatSegments(text: string): { text: string; bold: boolean }[] {
  const codes: string[] = [];
  const prepared = text
    .replaceAll(CODE, "")
    .replace(/^[ \t]*```[^\n]*(?:\n|$)/gm, "")
    .replace(/^([ \t]*)\*[ \t]+/gm, "$1- ")
    .replace(/`([^`\n]*)`/g, (_, code: string) => `${CODE}${codes.push(code) - 1}${CODE}`);
  const restore = (part: string) =>
    part.replace(new RegExp(`${CODE}(\\d+)${CODE}`, "g"), (_, i: string) => codes[Number(i)]);

  const segments: { text: string; bold: boolean }[] = [];
  const push = (part: string, bold: boolean) => {
    if (part) segments.push({ text: restore(part), bold });
  };
  let last = 0;
  for (const m of prepared.matchAll(EMPHASIS)) {
    push(prepared.slice(last, m.index), false);
    push(m[2], true);
    last = m.index + m[0].length;
  }
  push(prepared.slice(last), false);
  return segments;
}
