import { describe, expect, it } from "vitest";
import { chatSegments } from "../support-chat";

const render = (text: string) =>
  chatSegments(text)
    .map((s) => (s.bold ? `[${s.text}]` : s.text))
    .join("");

describe("chatSegments", () => {
  it("destaca com um, dois ou três asteriscos", () => {
    expect(render("NF 000001 · *Em Trânsito*")).toBe("NF 000001 · [Em Trânsito]");
    expect(render("**Status:** Entregue")).toBe("[Status:] Entregue");
    expect(render("***Atenção***: prazo curto")).toBe("[Atenção]: prazo curto");
  });

  it("não deixa asterisco nem crase soltos na resposta do Gemini", () => {
    const resposta =
      "A nota **TESTE124563 (Solicitação `SC-20261214-0713`) já foi Entregue**!\n\n" +
      "**Valor do frete:** R$ 150,00";
    expect(render(resposta)).toBe(
      "A nota [TESTE124563 (Solicitação SC-20261214-0713) já foi Entregue]!\n\n" +
        "[Valor do frete:] R$ 150,00",
    );
  });

  it("deixa literal o que está entre crases e some com as cercas de bloco", () => {
    expect(render("código `a*b*c` aqui")).toBe("código a*b*c aqui");
    expect(render("```\nSC-1\n```")).toBe("SC-1\n");
    expect(render("```json\n{}\n```\nfim")).toBe("{}\nfim");
  });

  it("troca o marcador de lista do Markdown por hífen", () => {
    expect(render("* Braspress\n  * Jadlog")).toBe("- Braspress\n  - Jadlog");
    expect(render("* **Braspress** — R$ 301,90")).toBe("- [Braspress] — R$ 301,90");
  });

  it("não confunde multiplicação nem asterisco sozinho com destaque", () => {
    expect(render("R$ 2.500,00 * 2 volumes")).toBe("R$ 2.500,00 * 2 volumes");
    expect(render("2 * 3 e 4 * 5")).toBe("2 * 3 e 4 * 5");
    expect(render("Linha\n*\nOutra")).toBe("Linha\n*\nOutra");
  });

  it("não perde texto", () => {
    expect(chatSegments("")).toEqual([]);
    expect(render("sem formatação nenhuma")).toBe("sem formatação nenhuma");
    expect(render("0 texto")).toBe("0 texto");
  });

  it("aguenta texto grande sem travar", () => {
    const big = "*a ".repeat(1500) + "\n".repeat(1000);
    const start = performance.now();
    expect(render(big)).toBe(big);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
