import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { io } from "socket.io-client";
import { env } from "./lib/env";
import { changeInbox, fetchInbox, InboxRole, InboxTab, mergeInbox, Notice } from "./partnerNotifications";

export function usePartnerInbox(token: string | null, role: InboxRole, visible: boolean, onCount: (count: number | null) => void) {
  const [tab, setTab] = useState<InboxTab>("unread");
  const [items, setItems] = useState<Notice[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [unread, setUnread] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const revision = useRef(0), mutationRevision = useRef(0), mutating = useRef(false), fetching = useRef(false);
  const scope = `${role}:${token ?? ""}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const load = useCallback(async (nextPage = 1, background = false) => {
    if (!token || mutating.current || (background && fetching.current)) return;
    const request = ++revision.current;
    fetching.current = true;
    if (!background) setLoading(true);
    try {
      const data = await fetchInbox(token, role, visible ? tab : "unread", visible ? nextPage : 1, visible ? undefined : 1);
      if (request !== revision.current) return;
      setUnread(data.totalUnread); onCount(data.totalUnread); setSyncedAt(new Date().toISOString());
      if (visible) { setItems(current => nextPage === 1 ? data.items : mergeInbox(current, data.items)); setTotal(data.total); setPage(nextPage); }
      setError(null);
    } catch (cause) {
      if (request === revision.current) {
        setError(cause instanceof Error ? cause.message : "Could not refresh notifications.");
        // An unknown count must never look like a verified zero.
        onCount(null);
      }
    } finally {
      if (request === revision.current) { fetching.current = false; setLoading(false); }
    }
  }, [token, role, tab, visible, onCount]);

  useEffect(() => {
    ++mutationRevision.current; mutating.current = false; setBusy(false);
    setUnread(null); onCount(null); setSyncedAt(null);
    return () => { ++mutationRevision.current; };
  }, [token, role, onCount]);
  useEffect(() => {
    ++revision.current; fetching.current = false;
    setItems([]); setTotal(null); setError(null);
    void load();
    return () => { ++revision.current; fetching.current = false; };
  }, [load]);
  useEffect(() => {
    if (!token) return;
    let foreground = AppState.currentState !== "background" && AppState.currentState !== "inactive";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (!foreground || timer) return;
      timer = setTimeout(() => { timer = undefined; void load(1, true); }, 350);
    };
    const subscription = AppState.addEventListener("change", state => {
      foreground = state === "active";
      if (foreground) { socket?.connect(); refresh(); } else socket?.disconnect();
    });
    let socket: ReturnType<typeof io> | undefined;
    try {
      const url = new URL(process.env.EXPO_PUBLIC_SOCKET_URL?.trim() || env.apiUrl);
      if (Platform.OS === "android" && ["localhost", "127.0.0.1"].includes(url.hostname)) url.hostname = "10.0.2.2";
      if (["http:","https:"].includes(url.protocol)) {
        socket = io(url.origin, { auth: {token}, transports:["websocket"], autoConnect:foreground, reconnection:true, reconnectionDelay:1000, reconnectionDelayMax:10000 });
        socket.on("notification:new", refresh); socket.on("connect", refresh);
      }
    } catch { /* HTTP polling remains available if realtime is not configured. */ }
    const poll = setInterval(refresh, 60000);
    return () => { clearInterval(poll); if (timer) clearTimeout(timer); subscription.remove(); socket?.disconnect(); };
  }, [token, load]);

  const mutate = async (action: "read" | "read-all" | "delete", item?: Notice) => {
    if (!token || mutating.current) return false;
    const mutation = ++mutationRevision.current;
    let saved = false;
    mutating.current = true; ++revision.current; fetching.current = false; setLoading(false); setBusy(true); setError(null);
    try {
      await changeInbox(token, role, action, item?.id);
      if (currentScope.current !== scope || mutation !== mutationRevision.current) return false;
      saved = true;
      if (action === "read-all") { setItems([]); setTotal(0); setUnread(0); onCount(0); }
      else {
        setItems(current => current.filter(note => note.id !== item?.id));
        if (action === "read" && tab === "unread" || action === "delete" && tab === "viewed") setTotal(current => current == null ? null : Math.max(0, current - 1));
        if (action === "read" && item?.unread) { const next = unread == null ? null : Math.max(0, unread - 1); setUnread(next); onCount(next); }
      }
      return true;
    } catch (cause) { if (currentScope.current === scope && mutation === mutationRevision.current) setError(cause instanceof Error ? cause.message : "Your change could not be saved."); return false; }
    finally { if (mutation === mutationRevision.current) { mutating.current = false; setBusy(false); if (saved && currentScope.current === scope) void load(); } }
  };
  return {tab, setTab, items, total, unread, page, loading, busy, error, setError, syncedAt, load, mutate};
}
export type PartnerInbox = ReturnType<typeof usePartnerInbox>;
