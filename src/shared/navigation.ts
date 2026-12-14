import {
  LayoutDashboard,
  FileText,
  ClipboardCheck,
  MapPin,
  Files,
  Headset,
  Receipt,
  Truck,
  Users,
  ShieldCheck,
  ScrollText,
  Settings,
  type LucideIcon,
} from "lucide-react";

/**
 * Fonte única da navegação: a sidebar, o breadcrumb e a paleta de comandos
 * leem daqui. Rota nova entra nesta lista e aparece nos três lugares.
 */

export interface NavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  /** Termos extras para a paleta de comandos achar a página. */
  keywords?: string[];
}

export interface NavGroup {
  label: string;
  adminOnly?: boolean;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Principal",
    items: [
      { title: "Painel", url: "/", icon: LayoutDashboard, keywords: ["dashboard", "início"] },
      { title: "Cotações", url: "/cotacoes", icon: FileText, keywords: ["frete", "orçamento"] },
      { title: "Contratações", url: "/contratacoes", icon: ClipboardCheck, keywords: ["cte"] },
      { title: "Rastreamento", url: "/rastreamento", icon: MapPin, keywords: ["entrega", "pod"] },
      { title: "Documentos", url: "/documentos", icon: Files, keywords: ["xml", "nfe", "nota"] },
      { title: "Atendimento", url: "/atendimento", icon: Headset, keywords: ["chat", "suporte"] },
    ],
  },
  {
    label: "Cadastros",
    items: [{ title: "Transportadoras", url: "/transportadoras", icon: Truck }],
  },
  {
    label: "Financeiro",
    adminOnly: true,
    items: [{ title: "Faturas", url: "/faturas", icon: Receipt, keywords: ["pagar", "boleto"] }],
  },
  {
    label: "Administração",
    adminOnly: true,
    items: [
      { title: "Usuários", url: "/usuarios", icon: Users },
      { title: "Auditoria", url: "/auditoria", icon: ShieldCheck },
      { title: "Logs", url: "/logs", icon: ScrollText },
      {
        title: "Configurações",
        url: "/configuracoes",
        icon: Settings,
        keywords: ["webhook", "notificação", "e-mail", "ia", "validade"],
      },
    ],
  },
];

/** Sub-rotas que não aparecem na sidebar mas precisam de nome no breadcrumb. */
const SUB_PAGES: Record<string, string> = {
  "/cotacoes/nova": "Nova cotação",
  "/cotacoes/resultado": "Resultado",
};

export function visibleGroups(isAdmin: boolean) {
  return NAV_GROUPS.filter((g) => isAdmin || !g.adminOnly);
}

export function isActivePath(current: string, url: string) {
  return url === "/" ? current === "/" : current === url || current.startsWith(`${url}/`);
}

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export interface Crumb {
  title: string;
  url: string;
}

/** "/cotacoes/nova" → [Cotações, Nova cotação]. O Painel não vira migalha. */
export function breadcrumbFor(pathname: string): Crumb[] {
  const parts = pathname.split("/").filter(Boolean);
  const crumbs: Crumb[] = [];
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    const title = SUB_PAGES[acc] ?? ALL_ITEMS.find((i) => i.url === acc)?.title;
    if (title) crumbs.push({ title, url: acc });
  }
  return crumbs;
}
