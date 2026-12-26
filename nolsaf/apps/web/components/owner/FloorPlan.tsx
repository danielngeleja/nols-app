"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, DoorOpen, Pencil, Plus } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { plural } from "./lineDays";
import { addDays, dayName, floorsOf, roomWords, stayLabel, takenOn, type Board, type BoardRoom } from "./boardDays";
import { useRoomsLive } from "./useRoomsLive";
import shared from "./owner-stay.module.css";
import board from "./room-board.module.css";
import css from "./floor-plan.module.css";

type Plan = { floors: Array<{ rooms: Array<{ name: string; pricePerNight: number; photos: string[] }> }> };

/** The saved plan is made from the room setup, so when the two differ it is simply made again. */
const fits = (plan: Plan, rooms: BoardRoom[]) => {
  const names = (list: Array<{ name: string; floor: number }>) => list.map((r) => `${r.floor}/${r.name}`).sort().join("|");
  return names(plan.floors.flatMap((f, floor) => f.rooms.map((r) => ({ name: r.name, floor })))) === names(rooms.map((r) => ({ name: r.planName, floor: r.floor })));
};
const stayOn = (room: BoardRoom, night: number) => room.stays.find((s) => night >= s.from && night < s.to);

/** The owner's building: floors joined by one line from the roof to the entrance, a window for each room. */
export default function FloorPlan({ home }: { home: string }) {
  const [data, setData] = useState<Board | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [open, setOpen] = useState<string | null>(null);
  const turn = useRef(0), panel = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const res = await apiClient.get<Board>("/api/owner/availability/board", { params: { home } });
      if (mine !== turn.current) return;
      setData(res.data);
      setProblem(null);
      const ref = res.data.home?.ref;
      if (ref && ref !== home) window.history.replaceState(null, "", `/owner/properties/${encodeURIComponent(ref)}/layout`);
    } catch (e) {
      if (mine === turn.current) setProblem(e);
    }
  }, [home]);
  useEffect(() => { void load(); }, [load]);
  useRoomsLive(data?.home?.id, () => void load());

  // Photos, prices and floors with no rooms come from the saved plan. The building still shows without it.
  const id = data?.home?.id, asked = useRef<number | null>(null);
  const rooms = data?.home?.rooms;
  useEffect(() => {
    if (!id || !rooms || asked.current === id) return;
    asked.current = id;
    void (async () => {
      const url = `/api/owner/properties/${id}/layout`;
      const saved = (await apiClient.get<Plan | null>(url)).data;
      const whole = rooms.length === 1 && !saved?.floors?.some((f) => f.rooms.length);
      setPlan(saved?.floors && (whole || fits(saved, rooms)) ? saved : (await apiClient.post<Plan>(`${url}/generate`)).data);
    })().catch(() => {});
  }, [id, rooms]);

  useEffect(() => { if (open) panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [open]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!data?.home) {
    return (
      <section className={shared.card} aria-label="Floor plan">
        {problem
          ? <div className={shared.trouble}><PageProblem compact what="home" title="Your floor plan did not open" cause={problem} back={{ href: "/owner/properties/availability", label: "Room availability" }} onRetry={() => void load()} /></div>
          : <div className={board.wait} role="status" aria-label="Loading your floor plan">{Array.from({ length: 5 }, (_, i) => <i key={i} />)}</div>}
      </section>
    );
  }

  const { today, nights } = data, view = data.home;
  const now = data.homes.find((h) => h.ref === view.ref) ?? { rooms: view.rooms.length, free: 0 };
  const floors = floorsOf(view.rooms, plan?.floors?.length);
  const path = `/owner/properties/${encodeURIComponent(view.ref)}/availability`, setup = `/owner/properties/add?id=${encodeURIComponent(view.ref)}`;
  const waiting = view.waiting.filter((w) => w.from <= 0 && w.to > 0);
  const known = new Map(plan?.floors?.flatMap((f) => f.rooms).map((r) => [r.name, r]) ?? []);
  const nrms = view.rooms.some((r) => stayOn(r, 0)?.show.by === "nrms");

  const details = (room: BoardRoom) => {
    const more = known.get(room.planName), stay = stayOn(room, 0);
    return (
      <div ref={panel} className={css.open}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {more?.photos?.[0] && <img src={more.photos[0]} alt="" />}
        <div className={css.about}>
          <b>{room.name}</b>{(more?.pricePerNight ?? 0) > 0 && <span>{view.currency} {Math.round(more!.pricePerNight).toLocaleString("en-US")} a night</span>}
          <p>{roomWords(room, today, nights)}</p>
        </div>
        <div className={css.next}>
          <div className={css.nights} role="img" aria-label={`The next ${nights} nights, ${Array.from({ length: nights }, (_, n) => n).filter((n) => !takenOn(room, n)).length} free`}>
            {Array.from({ length: nights }, (_, n) => { const s = stayOn(room, n); return <i key={n} data-is={s?.kind} data-by={s?.show.by} />; })}
          </div>
          <p><span>Tonight</span><span>{dayName(addDays(today, nights - 1), today)}</span></p>
        </div>
        <div className={shared.buttons}>
          {stay?.show.by === "nolsaf" && (stay.show.here && stay.show.bookingReference
            ? <Link href={`/owner/bookings/checked-in/${encodeURIComponent(stay.show.bookingReference)}`} className={shared.ghost}>Open stay</Link>
            : <Link href="/owner/bookings/validate" className={shared.ghost}>Check in</Link>)}
          <Link href={`${path}?roomName=${encodeURIComponent(room.planName)}`} className={shared.go}><Plus aria-hidden />Hold nights</Link>
        </div>
      </div>
    );
  };

  return (
    <section className={shared.card} aria-label="Floor plan">
      <div className={shared.lineTop}><Link href={path} className={shared.back}><ArrowLeft aria-hidden /> Room availability</Link></div>
      <header className={shared.top}>
        <div>
          <h1>{now.rooms > 1 ? `${now.free} of ${now.rooms} rooms free tonight` : now.free ? "Your home is free tonight" : "Your home is taken tonight"}</h1>
          <p className={shared.soft}>{view.title}, {plural(floors.length, "floor", "floors")}. Touch a room to see its next nights.</p>
        </div>
        <Link href={setup} className={shared.ghost}><Pencil aria-hidden />Edit rooms and floors</Link>
      </header>
      <div className={board.key}>
        <span><i data-is="booked" />On NoLSAF</span>{nrms && <span><i data-is="nrms" />In NRMS</span>}<span><i data-is="held" />Held by you</span><span><i />Free</span>
      </div>
      {problem !== null && <p className={board.stale} role="alert">These rooms may be out of date. <button type="button" onClick={() => void load()}>Try again</button></p>}
      {waiting.length > 0 && <ul className={board.waiting}>{waiting.map((w, i) => <li key={i}><b>{stayLabel(w)}</b>, {plural(w.rooms, "room", "rooms")} tonight, not named yet</li>)}</ul>}

      <ol className={css.building}>
        {floors.map((f) => {
          const chosen = f.rooms.find((r) => r.planName === open);
          return (
            <li key={f.floor} data-open={chosen ? "" : undefined}>
              <i className={css.stop} aria-hidden>{f.floor || "G"}</i>
              <h2>{f.label}<small>{f.rooms.length ? `${f.rooms.filter((r) => !takenOn(r, 0)).length} of ${f.rooms.length} free` : "No rooms yet"}</small></h2>
              <div className={css.floor}>
                {!f.rooms.length && <Link href={setup} className={css.empty}><Plus aria-hidden />Place rooms on this floor</Link>}
                {f.kinds.map((k) => (
                  <div key={k.type} className={css.kind}>
                    {view.rooms.length > 1 && <span>{k.type}</span>}
                    <div>{k.rooms.map((r) => {
                      const s = stayOn(r, 0);
                      return <button key={r.planName} type="button" data-is={s?.kind} data-by={s?.show.by} aria-expanded={r === chosen} aria-label={`${r.name}, ${s ? stayLabel(s) : "free"} tonight`} onClick={() => setOpen(r === chosen ? null : r.planName)}>{r.name.startsWith(`${r.type} `) ? r.name.slice(r.type.length + 1) : r.name}</button>;
                    })}</div>
                  </div>
                ))}
              </div>
              {chosen && details(chosen)}
            </li>
          );
        })}
        <li className={css.door}><i className={css.stop} aria-hidden><DoorOpen /></i><h2>Entrance</h2></li>
      </ol>
    </section>
  );
}
