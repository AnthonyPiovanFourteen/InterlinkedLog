import type { Transition } from "motion/react";

/**
 * Presets de movimento. Espelham os tokens --dur-* e --ease-* do CSS para que
 * o que anima em JS e o que anima em CSS tenham o mesmo “ritmo”.
 */

export const ease = {
  out: [0.2, 0.8, 0.2, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

export const duration = {
  fast: 0.12,
  base: 0.2,
  slow: 0.32,
} as const;

export const spring = {
  /** Indicadores que deslizam (item ativo, abas): chega rápido, sem quicar. */
  snappy: { type: "spring", stiffness: 520, damping: 42, mass: 0.8 } satisfies Transition,
  /** Painéis e blocos maiores. */
  gentle: { type: "spring", stiffness: 300, damping: 34 } satisfies Transition,
};

/** Entrada de página: sobe 6px e aparece. Sem saída, para a navegação não esperar. */
export const pageEnter = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: duration.base, ease: ease.out },
} as const;
