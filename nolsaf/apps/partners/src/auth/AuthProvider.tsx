import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { apiRequest, signInWithNativePasskey, subscribeSessionInvalidation } from "@nolsaf/native-ui";
import { getCurrentAccount, loginWithPassword, logoutSession, verifyAuthenticatorSignIn } from "./authApi";
import { clearStoredToken, getStoredToken, storeToken } from "./secureSession";
import { AccountMfaChallenge, AuthState, AuthUser, LoginResponse } from "./types";
import { PartnerSessionController } from "./sessionController";
import { startSessionMonitor } from "./sessionMonitor";
type AuthContextValue = AuthState & {
  signIn: (email: string, password: string) => Promise<AccountMfaChallenge | null>;
  confirmAuthenticatorSignIn: (challengeId: string, code: string, useBackupCode: boolean) => Promise<void>;
  signInWithPasskey: () => Promise<AccountMfaChallenge | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  adoptSession: (token: string, user: AuthUser) => Promise<void>;
};
const AuthContext = createContext<AuthContextValue | null>(null);
export function AuthProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<AuthState>({ status: "loading", token: null, user: null, error: null });
  const manager = useRef<PartnerSessionController | null>(null);
  if (!manager.current) manager.current = new PartnerSessionController({ getToken: getStoredToken, saveToken: storeToken, clearToken: clearStoredToken, getAccount: getCurrentAccount, logout: logoutSession, onState: setState });
  const session = manager.current;
  useEffect(() => {
    const unsubscribe = subscribeSessionInvalidation(event => session.invalidate(event.token));
    void session.bootstrap();
    return unsubscribe;
  }, [session]);
  useEffect(() => {
    if (state.status !== "authenticated" || !state.token) return;
    const token = state.token;
    const monitor = startSessionMonitor({ token, load: signal => apiRequest("/api/auth/session", { token, signal }), expire: expired => session.invalidate(expired), isActive: () => AppState.currentState !== "background" && AppState.currentState !== "inactive" });
    const listener = AppState.addEventListener("change", next => { if (next === "active") monitor.resume(); });
    return () => { listener.remove(); monitor.stop(); };
  }, [session, state.status, state.token]);
  const acceptLogin = useCallback(async (response: Omit<LoginResponse, "ok"> & { ok?: boolean }): Promise<AccountMfaChallenge | null> => {
    if (response.mfaRequired && response.challengeId) return { challengeId: response.challengeId, method: response.method === "SMS" ? "SMS" : "TOTP", phoneMasked: response.phoneMasked };
    if (!response.ok || !response.token || !response.user) throw new Error(response.message || response.error || "Sign-in failed.");
    await session.establish(response.token, response.user);
    return null;
  }, [session]);
  const signIn = useCallback(async (email: string, password: string) => {
    setState(current => ({ ...current, error: null }));
    return acceptLogin(await loginWithPassword(email, password));
  }, [acceptLogin]);
  const confirmAuthenticatorSignIn = useCallback(async (challengeId: string, code: string, useBackupCode: boolean) => {
    const response = await verifyAuthenticatorSignIn(challengeId, code, useBackupCode);
    if (!response.ok || !response.token || !response.user) throw new Error(response.message || response.error || "Verification failed.");
    await session.establish(response.token, response.user);
  }, [session]);
  const signInWithPasskey = useCallback(async () => {
    setState(current => ({ ...current, error: null }));
    return acceptLogin(await signInWithNativePasskey<AuthUser>());
  }, [acceptLogin]);
  const signOut = useCallback(() => session.signOut(), [session]);
  const refreshProfile = useCallback(() => session.refresh(), [session]);
  const adoptSession = useCallback((token: string, user: AuthUser) => session.establish(token, user), [session]);
  const value = useMemo<AuthContextValue>(() => ({ ...state, signIn, confirmAuthenticatorSignIn, signInWithPasskey, signOut, refreshProfile, adoptSession }), [adoptSession, confirmAuthenticatorSignIn, refreshProfile, signIn, signInWithPasskey, signOut, state]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error("useAuth must be used inside AuthProvider."); return value; }
