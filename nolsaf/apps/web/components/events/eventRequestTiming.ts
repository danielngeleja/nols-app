"use client";

import { useEffect, useState } from "react";

type RequestWindow = {
  status: string;
  startsAt: string;
  expiresAt?: string | null;
  holdExpiresAt?: string | null;
};

export function requestDeadline(request: RequestWindow) {
  const { status, startsAt, expiresAt, holdExpiresAt } = request;
  if (!["WAITING_OWNER", "OWNER_CONFIRMED", "READY_TO_PAY", "PAYMENT_PENDING"].includes(status)) return null;
  const times = [startsAt, expiresAt, holdExpiresAt].flatMap(value => {
    const timestamp = value ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) ? [timestamp] : [];
  });
  if (!times.length) return null;
  const kind = status === "PAYMENT_PENDING" ? "Checkout window" : status === "WAITING_OWNER" ? "Request window" : "Availability hold";
  return { at: Math.min(...times), kind };
}

export function formatRequestCountdown(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map(part => String(part).padStart(2, "0"))
    .join(":");
}

export function useRequestClock(deadline: number | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (deadline === null) return;
    // Read the clock each tick so background-tab throttling cannot extend a hold.
    const update = () => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) window.clearInterval(timer);
    };
    const timer = window.setInterval(update, 1000);
    update();
    return () => window.clearInterval(timer);
  }, [deadline]);
  return now;
}
