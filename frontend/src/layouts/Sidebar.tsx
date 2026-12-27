import { useQuery } from "@tanstack/react-query";
import { ChevronsUpDown, LogOut } from "lucide-react";
import { NavLink } from "react-router-dom";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth, useCurrentUser } from "@/hooks/useAuth";
import { handoffsService } from "@/services/handoffs";
import { errorMessage } from "@/services/http";
import { queryKeys } from "@/services/queryKeys";
import { cn } from "@/utils/cn";
import { ROLE_LABELS } from "@/utils/labels";

import { NAVIGATION } from "./navigation";

const HANDOFF_POLL_MS = 30_000;

interface SidebarProps {
  /** Hidden in the mobile drawer, whose own header already shows it. */
  showOrganization?: boolean;
  onNavigate?: () => void;
}

export function Sidebar({ showOrganization = true, onNavigate }: SidebarProps) {
  const { organization } = useCurrentUser();
  const openHandoffs = useQuery({
    queryKey: queryKeys.handoffs.openCount,
    queryFn: handoffsService.openCount,
    refetchInterval: HANDOFF_POLL_MS,
  });
  const openCount = openHandoffs.data?.count ?? 0;

  return (
    <div className="flex h-full w-full flex-col">
      {showOrganization ? (
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200 px-4">
          <span aria-hidden className="flex size-5 items-center justify-center rounded bg-accent text-[11px] font-semibold text-white">
            {organization.name.charAt(0).toUpperCase()}
          </span>
          <span className="truncate text-[13px] font-semibold text-zinc-900">{organization.name}</span>
        </div>
      ) : null}

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3">
        {NAVIGATION.map((group, index) => (
          <div key={group.label ?? index} className="mb-4">
            {group.label ? <p className="mb-1 px-2 text-[11px] font-medium text-zinc-400">{group.label}</p> : null}
            <ul className="flex flex-col gap-px">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        "flex h-8 items-center gap-2 rounded-md px-2 text-[13px]",
                        isActive
                          ? "bg-zinc-200/60 font-medium text-accent"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
                      )
                    }
                  >
                    <item.icon className="size-4 shrink-0" strokeWidth={1.75} />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.showsOpenHandoffs && openCount > 0 ? (
                      <span
                        aria-label={`${openCount} open`}
                        className="min-w-5 rounded bg-amber-100 px-1 text-center text-[11px] font-medium text-amber-800 tabular-nums"
                      >
                        {openCount}
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <UserMenu />
    </div>
  );
}

function UserMenu() {
  const { user } = useCurrentUser();
  const { logout } = useAuth();

  const signOut = () => {
    logout().catch((error: unknown) => toast.error(errorMessage(error)));
  };

  return (
    <div className="shrink-0 border-t border-zinc-200 p-2">
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-zinc-100">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-zinc-900">{user.full_name}</span>
            <span className="block truncate text-xs text-zinc-500">{ROLE_LABELS[user.role]}</span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-zinc-400" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={signOut}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
