import {
  Building2,
  CalendarCheck,
  ChartColumn,
  CircleAlert,
  FileText,
  Headset,
  History,
  LayoutDashboard,
  Phone,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Only "/" needs an exact match; every other item stays active on its detail pages. */
  end?: boolean;
  showsOpenHandoffs?: boolean;
}

export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

export const NAVIGATION: NavGroup[] = [
  { label: null, items: [{ to: "/", label: "Overview", icon: LayoutDashboard, end: true }] },
  {
    label: "Receivables",
    items: [
      { to: "/customers", label: "Customers", icon: Building2 },
      { to: "/invoices", label: "Invoices", icon: FileText },
    ],
  },
  {
    label: "Collections",
    items: [
      { to: "/voice-agent", label: "AI Voice Agent", icon: Phone },
      { to: "/promises", label: "Payment Promises", icon: CalendarCheck },
      { to: "/disputes", label: "Disputes", icon: CircleAlert },
      { to: "/handoffs", label: "Handoffs", icon: Headset, showsOpenHandoffs: true },
      { to: "/calls", label: "Call History", icon: History },
    ],
  },
  { label: "Reporting", items: [{ to: "/analytics", label: "Analytics", icon: ChartColumn }] },
  { label: "Workspace", items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];
