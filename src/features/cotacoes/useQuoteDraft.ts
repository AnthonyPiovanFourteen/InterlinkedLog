import { useEffect, useRef, useState } from "react";
import type { CargoMode, FormState, ItemForm } from "./form";

const KEY = "il-draft-cotacao";

export interface QuoteDraft {
  form: FormState;
  items: ItemForm[];
  mode: CargoMode;
  step: number;
  savedAt: number;
}

function read(): QuoteDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as QuoteDraft;
    return d && d.form ? d : null;
  } catch {
    return null;
  }
}

/**
 * Guarda o preenchimento da nova cotação no navegador. Se a pessoa fechar a
 * aba ou navegar para outra tela, o que digitou volta quando ela retornar.
 *
 * `restored` traz o rascunho encontrado na abertura (uma vez). `save` grava
 * com um pequeno atraso para não escrever a cada tecla; `clear` descarta.
 */
export function useQuoteDraft(isEmpty: (d: Omit<QuoteDraft, "savedAt">) => boolean) {
  const [restored, setRestored] = useState<QuoteDraft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    setRestored(read());
    return () => clearTimeout(timer.current);
  }, []);

  const save = (d: Omit<QuoteDraft, "savedAt">) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      try {
        if (isEmpty(d)) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, JSON.stringify({ ...d, savedAt: Date.now() }));
      } catch {
        // armazenamento indisponível: segue sem rascunho
      }
    }, 400);
  };

  const clear = () => {
    clearTimeout(timer.current);
    try {
      localStorage.removeItem(KEY);
    } catch {
      // idem
    }
  };

  return { restored, save, clear };
}
