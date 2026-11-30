import type { Metadata } from "next";

import { ActivateAccountForm } from "@/app/components/activate-account-form";

export const metadata: Metadata = {
  title: "Activar cuenta · OpenDayCare",
};

// Real registration (SPEC 11): the visual shell of activar-cuenta.dc.html
// (SPEC 03) now lives in the client component, which validates the code via
// the RPC and signs the parent up.
export default function ActivateAccountPage() {
  return <ActivateAccountForm />;
}
