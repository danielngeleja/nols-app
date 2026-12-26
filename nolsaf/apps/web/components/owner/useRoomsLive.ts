import { useEffect, useRef } from "react";
import { io } from "socket.io-client";

/** Calls `load` when someone books, or another phone holds a room, so the page follows without a refresh. */
export function useRoomsLive(id: number | undefined, load: () => void) {
  const latest = useRef(load);
  useEffect(() => { latest.current = load; }, [load]);
  useEffect(() => {
    if (!id) return;
    const url = (process.env.NEXT_PUBLIC_SOCKET_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000").replace(/\/$/, "");
    const socket = io(url, { transports: ["websocket", "polling"], withCredentials: true });
    socket.on("connect", () => socket.emit("join-property-availability", { propertyId: id }));
    socket.on("availability:update", () => latest.current());
    return () => { socket.emit("leave-property-availability", { propertyId: id }); socket.disconnect(); };
  }, [id]);
}
