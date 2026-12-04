
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { NAVIGATION_PERMISSIONS } from "@/lib/navigation-permissions";

type BottomNavProps = {
  role?: string;
};

const ALL_NAV_ITEMS = [
  { href: "/", label: "Home", icon: "⌂" },
  { href: "/crm", label: "CRM", icon: "♙" },
  { href: "/sales", label: "Sales Results", icon: "▥" },
  { href: "/memo", label: "Memo", icon: "▤" },
  { href: "/team", label: "Team", icon: "♧" },
  { href: "/staff", label: "Staff", icon: "⚙" },
];

export default function BottomNav({ role }: BottomNavProps) {
  const pathname = usePathname();

  const normalizedRole = role?.trim().toUpperCase();

  const allRoles = ["DIRECTOR", "GAM", "AM", "SC", "ID"];

  const navItems = ALL_NAV_ITEMS.filter((item) => {
    // Memo: Allow all Action Force roles
    if (item.href === "/memo") {
      return allRoles.includes(normalizedRole ?? "");
    }

    // Team and Staff: Director only
    if (item.href === "/team" || item.href === "/staff") {
      return normalizedRole === "DIRECTOR";
    }

    // Other navigation items: Follow existing permissions
    const allowedRoles = NAVIGATION_PERMISSIONS[item.href] ?? [];

    return normalizedRole
      ? allowedRoles.some(
          (allowedRole) =>
            allowedRole.toUpperCase() === normalizedRole
        )
      : false;
  });

  const isDirector = normalizedRole === "DIRECTOR";

  return (
    <nav
      className={`af-bottom-nav${
        isDirector ? " af-bottom-nav-director" : ""
      }`}
      aria-label="Main navigation"
    >
      {navItems.map((item) => {
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href ||
              pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`af-bottom-nav-item${
              active ? " active" : ""
            }`}
            aria-current={active ? "page" : undefined}
          >
            <span className="af-bottom-nav-icon" aria-hidden="true">
              {item.icon}
            </span>

            <span className="af-bottom-nav-label">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
