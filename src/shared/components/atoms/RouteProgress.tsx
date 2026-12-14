import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useIsFetching } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";

/**
 * Fio de progresso na base do header. Aparece quando a rota está carregando
 * ou quando uma consulta busca dados pela primeira vez (refetch em segundo
 * plano não conta: a tela já tem o que mostrar). Espera 150ms antes de
 * aparecer para não piscar em respostas rápidas.
 */
export function RouteProgress() {
  const routerBusy = useRouterState({ select: (s) => s.status === "pending" });
  const firstLoads = useIsFetching({ predicate: (q) => q.state.data === undefined });
  const busy = routerBusy || firstLoads > 0;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!busy) {
      setVisible(false);
      return;
    }
    const id = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(id);
  }, [busy]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="progressbar"
          aria-label="Carregando"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.3, delay: 0.1 } }}
          className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 overflow-hidden"
        >
          <div className="h-full w-full origin-left animate-route-progress rounded-full bg-primary" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
