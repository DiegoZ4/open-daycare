import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getProfile } from "../auth-guard";

// Role gate for /staff/*: parents are redirected to their own panel. The
// cached profile fetch is shared with the shell, so this adds no extra
// query. No session falls through to the shell guard, which sends the
// visitor to /login.
// The check runs inside its own Suspense boundary: getProfile() hits
// cookies/connection (runtime APIs under cacheComponents), and the segment
// needs the boundary to keep prerendered shells and instant navigations
// valid (same pattern as the shell guard).
async function StaffGate({ children }: { children: ReactNode }) {
  const profile = await getProfile();
  if (profile?.role === "parent") {
    redirect("/family");
  }

  return children;
}

export default function StaffGateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense fallback={null}>
      <StaffGate>{children}</StaffGate>
    </Suspense>
  );
}

