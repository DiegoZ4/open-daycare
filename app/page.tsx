import { Suspense } from "react";
import { redirect } from "next/navigation";

import { getProfile } from "@/app/(app)/auth-guard";

// Entry point: routes each visitor by role (role-based-routing spec).
// getProfile() runs connection() + cookies() internally, so the redirect
// decision happens at request time inside a Suspense boundary under
// cacheComponents — same shape as the shell guard.
async function RoleRedirect(): Promise<never> {
  const profile = await getProfile();
  if (!profile) {
    return redirect("/login");
  }
  if (profile.role === "parent") {
    return redirect("/family");
  }
  return redirect("/staff");
}

export default function RootPage() {
  return (
    <Suspense fallback={null}>
      <RoleRedirect />
    </Suspense>
  );
}
