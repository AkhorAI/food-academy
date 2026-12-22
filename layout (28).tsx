import type { ReactNode } from "react";
import OrgLayout from "../org/layout.tsx";

/** People pages share the Organization frame (same guard: any user who can see the org). */
export default function PeopleLayout({ children }: { children: ReactNode }) {
  return <OrgLayout>{children}</OrgLayout>;
}
