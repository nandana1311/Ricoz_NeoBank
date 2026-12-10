import { PERMISSIONS, type Permission } from "@/lib/permissions.mjs";

export type NavigationItem = Readonly<{
  href: string;
  label: string;
  permission: Permission;
  available: boolean;
}>;

export const NAVIGATION_ITEMS: readonly NavigationItem[] = [
  { href: "/", label: "Overview", permission: PERMISSIONS.WORKSPACE_VIEW, available: true },
  { href: "/deals", label: "Deals", permission: PERMISSIONS.DEALS_VIEW, available: true },
  {
    href: "/commissions",
    label: "Commissions",
    permission: PERMISSIONS.COMMISSIONS_VIEW,
    available: false,
  },
  { href: "/expenses", label: "Expenses", permission: PERMISSIONS.EXPENSES_VIEW, available: false },
  {
    href: "/documents",
    label: "Documents",
    permission: PERMISSIONS.DOCUMENTS_VIEW,
    available: false,
  },
  { href: "/reports", label: "Reports", permission: PERMISSIONS.REPORTS_VIEW, available: false },
  { href: "/settings", label: "Settings", permission: PERMISSIONS.WORKSPACE_VIEW, available: true },
];

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
