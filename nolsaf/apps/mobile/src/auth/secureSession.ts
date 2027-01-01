import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { clearSavedTickets } from "../events/savedTickets";
import type { AuthUser } from "./types";

const TOKEN_KEY = "nolsaf.mobile.authToken";
/** The account as last seen, so the app can open signed in without internet. Encrypted like the token. */
const ACCOUNT_KEY = "nolsaf.mobile.account";

function getWebStorage() {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    return null;
  }
  return window.localStorage;
}

export async function getStoredToken() {
  const storage = getWebStorage();
  if (storage) {
    return storage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function storeToken(token: string) {
  const storage = getWebStorage();
  if (storage) {
    storage.setItem(TOKEN_KEY, token);
    return;
  }

  await SecureStore.setItemAsync(TOKEN_KEY, token, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY
  });
}

export async function clearStoredToken() {
  // Event tickets kept for offline belong to the account that leaves.
  void clearSavedTickets();
  const storage = getWebStorage();
  if (storage) {
    storage.removeItem(TOKEN_KEY);
    storage.removeItem(ACCOUNT_KEY);
    return;
  }

  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } finally {
    await SecureStore.deleteItemAsync(ACCOUNT_KEY).catch(() => undefined);
  }
}

/** Ties a saved account to its own sign-in, so it can never open for another one. */
const mark = (token: string) => token.slice(-24);

/** Only what the app needs to open; the rest comes from the server. */
export async function storeAccount(token: string, user: AuthUser) {
  const { id, role, name, fullName, email, phone, twoFactorEnabled, emailVerifiedAt, phoneVerifiedAt, registrationStatus } = user;
  const avatarUrl = user.avatarUrl && user.avatarUrl.length < 400 ? user.avatarUrl : null;
  const value = JSON.stringify({ mark: mark(token), user: { id, role, name, fullName, email, phone, avatarUrl, twoFactorEnabled, emailVerifiedAt, phoneVerifiedAt, registrationStatus } });
  const storage = getWebStorage();
  if (storage) {
    storage.setItem(ACCOUNT_KEY, value);
    return;
  }
  await SecureStore.setItemAsync(ACCOUNT_KEY, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function getStoredAccount(token: string): Promise<AuthUser | null> {
  try {
    const storage = getWebStorage();
    const value = storage ? storage.getItem(ACCOUNT_KEY) : await SecureStore.getItemAsync(ACCOUNT_KEY);
    const saved = value ? (JSON.parse(value) as { mark?: string; user?: AuthUser }) : null;
    return saved?.mark === mark(token) && saved.user?.id ? saved.user : null;
  } catch {
    return null;
  }
}
