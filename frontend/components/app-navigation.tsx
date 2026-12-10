"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAVIGATION_ITEMS, isActivePath } from "@/components/navigation-items";
import { useWorkspaceAccess } from "@/components/use-workspace-access";

export function AppNavigation() {
  const pathname = usePathname();
  const { can } = useWorkspaceAccess();
  const items = NAVIGATION_ITEMS.filter((item) => can(item.permission));

  return (
    <nav className="app-navigation" aria-label="Workspace navigation">
      <ul>
        {items.map((item) => {
          const active = isActivePath(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={active ? "is-active" : undefined}
              >
                <span>{item.label}</span>
                {!item.available && (
                  <span className="nav-soon">
                    Soon<span className="visually-hidden">, not yet available</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
