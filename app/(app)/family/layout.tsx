import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getProfile } from "../auth-guard";

// Role gate for /family/*: only parents browse here; staff and admins are
// sent back to the staff panel. The cached profile fetch is shared with the
// shell, so this adds no extra query. Without a session the visitor goes to
// /login (the shell guard covers the same case).
// The check runs inside its own Suspense boundary: getProfile() hits
// cookies/connection (runtime APIs under cacheComponents), and the segment
// needs the boundary to keep prerendered shells and instant navigations
// valid (same pattern as the shell guard).
async function FamilyGate({ children }: { children: ReactNode }) {
  const profile = await getProfile();
  if (!profile) {
    redirect("/login");
  }
  if (profile.role !== "parent") {
    redirect("/staff");
  }

  return children;
}

export default function FamilyGateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense fallback={null}>
      <FamilyGate>{children}</FamilyGate>
    </Suspense>
  );
}

