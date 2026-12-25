"use client";

import { useEffect, useMemo, useState } from "react";
import apiClient from "@/lib/apiClient";
import ActionDialog from "@/components/security-centre/ActionDialog";
import { SecurityContext, type SecurityPulse } from "@/components/security-centre/securityApi";

/** Suspend or restore an account under the Security Centre rule: fresh passkey and a reason. */
export default function SuspendAccountDialog({ mode, userId, passkeyUntil, onClose, onDone }: {
  mode: "suspend" | "unsuspend" | null;
  userId: number;
  /** When this admin's passkey sign-in stops counting as fresh. */
  passkeyUntil: string | null;
  onClose: () => void;
  onDone: (mode: "suspend" | "unsuspend") => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!mode) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [mode]);

  // Only the screen follows this clock. The server checks the passkey again.
  const canAct = Boolean(passkeyUntil) && new Date(passkeyUntil as string).getTime() > now;
  const pulse = useMemo<SecurityPulse>(() => ({
    access: { canRead: false, canAct, interimAccess: false, activeAdmins: null, passkeyFresh: canAct },
    open: null, loading: false, error: null, denied: false, refresh: () => undefined,
  }), [canAct]);

  const suspend = mode !== "unsuspend";
  return (
    <SecurityContext.Provider value={pulse}>
      <ActionDialog
        open={Boolean(mode)}
        onClose={onClose}
        danger={suspend}
        title={suspend ? "Suspend this account" : "Restore this account"}
        description={suspend ? "Sign-in is refused and every session ends now. Records are kept." : "The person can sign in again."}
        confirmLabel={suspend ? "Suspend account" : "Restore account"}
        run={(reason) => apiClient.post(`/api/admin/users/${userId}/${suspend ? "suspend" : "unsuspend"}`, { reason })}
        onDone={() => onDone(suspend ? "suspend" : "unsuspend")}
      />
    </SecurityContext.Provider>
  );
}
