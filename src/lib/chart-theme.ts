/**
 * Cores e estilos compartilhados dos gráficos. Tudo aponta para os tokens de
 * `styles.css`, então os gráficos acompanham a paleta e o modo escuro.
 */

/** Série categórica, na ordem em que as cores se distinguem melhor. */
export const SERIES = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-5)",
  "var(--chart-4)",
] as const;

export const seriesColor = (i: number) => SERIES[i % SERIES.length];

/** Status de cotação → cor semântica (mesma lógica do StatusBadge). */
export const QUOTATION_STATUS: Record<string, { label: string; color: string }> = {
  RASCUNHO: { label: "Rascunho", color: "var(--warning)" },
  VALIDA: { label: "Válida", color: "var(--info)" },
  EXPIRADA: { label: "Expirada", color: "var(--muted-foreground)" },
  CONTRATADA: { label: "Contratada", color: "var(--success)" },
  CANCELADA: { label: "Cancelada", color: "var(--destructive)" },
};

export const axisTick = { fontSize: 12, fill: "var(--muted-foreground)" } as const;

export const tooltipProps = {
  cursor: { fill: "var(--primary-subtle)" },
  contentStyle: {
    background: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    boxShadow: "var(--shadow-md)",
    fontSize: 12,
    padding: "6px 10px",
  },
  labelStyle: { color: "var(--muted-foreground)", marginBottom: 2 },
  itemStyle: { color: "var(--popover-foreground)", padding: 0 },
} as const;

/** Duração única para a entrada dos gráficos: cresce, não “quica”. */
export const chartAnimation = {
  isAnimationActive: true,
  animationDuration: 320,
  animationEasing: "ease-out",
} as const;

export const mapColors = {
  land: "var(--muted)",
  border: "var(--border)",
  landHover: "var(--accent)",
  markerStroke: "var(--card)",
} as const;
