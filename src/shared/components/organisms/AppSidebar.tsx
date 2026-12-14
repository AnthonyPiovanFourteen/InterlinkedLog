import { Link, useRouterState } from "@tanstack/react-router";
import { LayoutGroup, motion } from "motion/react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/use-auth";
import { isActivePath, visibleGroups } from "@/shared/navigation";
import { UserMenu } from "@/shared/components/organisms/UserMenu";
import { spring } from "@/shared/motion";

export function AppSidebar() {
  const { isAdmin } = useAuth();
  const { isMobile, setOpenMobile } = useSidebar();
  const currentPath = useRouterState({ select: (s) => s.location.pathname });

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border px-3">
        <Link to="/" className="flex items-center gap-2.5 rounded-md">
          <img
            src="/logo-mark.png"
            alt=""
            aria-hidden="true"
            className="h-8 w-8 shrink-0 object-contain"
          />
          <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
            <span className="text-sm font-semibold tracking-tight">
              Interlinked<span className="text-primary">Log</span>
            </span>
            <span className="text-2xs text-muted-foreground">Gestão de fretes</span>
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent className="gap-0 py-1">
        {/* Um único LayoutGroup: o realce do item ativo desliza entre grupos. */}
        <LayoutGroup id="sidebar-nav">
          {visibleGroups(isAdmin).map((group) => (
            <SidebarGroup key={group.label} className="py-1.5">
              <SidebarGroupLabel className="text-2xs uppercase tracking-wider">
                {group.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const active = isActivePath(currentPath, item.url);
                    return (
                      <SidebarMenuItem key={item.url}>
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          tooltip={item.title}
                          className="relative isolate transition-colors duration-(--dur-fast) hover:bg-sidebar-accent/55 data-[active=true]:bg-transparent data-[active=true]:text-sidebar-accent-foreground"
                        >
                          <Link to={item.url} onClick={() => isMobile && setOpenMobile(false)}>
                            {active && (
                              <motion.span
                                layoutId="sidebar-active"
                                transition={spring.snappy}
                                aria-hidden="true"
                                className="absolute inset-0 -z-10 rounded-md bg-sidebar-accent"
                              >
                                <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-sidebar-primary group-data-[collapsible=icon]:hidden" />
                              </motion.span>
                            )}
                            <item.icon />
                            <span>{item.title}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </LayoutGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <UserMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
