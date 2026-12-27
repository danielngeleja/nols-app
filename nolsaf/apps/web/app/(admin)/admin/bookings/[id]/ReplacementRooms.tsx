"use client";

import { useState, useRef, useEffect } from "react";
import { ArrowLeft, ArrowRight, BedDouble, Check, ChevronLeft, ChevronRight, Hotel, MapPin, Users } from "lucide-react";
import apiClient from "@/lib/apiClient";
import css from "./replacementRooms.module.css";

export type Option = {
  propertyId: number;
  title: string;
  ownerId: number;
  type: string;
  hotelStar?: string;
  owner: { name?: string; phone?: string; email?: string };
  area: string;
  km: number | null;
  room: string;
  roomCode: string | null;
  free: number;
  listTotal: number;
  ownerNet: number;
};
type Room = Option & {
  beds: string;
  capacity: number | null;
  description: string;
  amenities: string[];
  photos: string[];
};
type Details = {
  version: string;
  checkIn: string;
  checkOut: string;
  address: string;
  description: string;
  amenities: string[];
  photos: string[];
  rooms: Room[];
};
const money = (amount: number) => "TZS " + amount.toLocaleString("en-TZ");
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Dar_es_Salaam",
  });
const distance = (km: number | null) => (km == null ? "Distance unknown" : km.toFixed(1) + " km away");

function Gallery({ photos, label }: { photos: string[]; label: string }) {
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);
  const list = photos.filter((src) => !failed.includes(src));
  if (!list.length) return null;
  const current = index % list.length;
  const url = list[current];
  return (
    <div className={css.gallery}>
      {/* The listing can include owner hosted images outside Next's optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={label + " photo " + (current + 1)}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed((previous) => [...previous, url])}
      />
      {list.length > 1 && (
        <>
          <button
            type="button"
            aria-label={"Previous photo of " + label}
            onClick={() => setIndex((current + list.length - 1) % list.length)}
          >
            <ChevronLeft size={18} />
          </button>
          <span aria-live="polite">
            {current + 1} / {list.length}
          </span>
          <button
            type="button"
            aria-label={"Next photo of " + label}
            onClick={() => setIndex((current + 1) % list.length)}
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}

export default function ReplacementRooms({
  url,
  params,
  version,
  options,
  required,
  paid,
  choice,
  choose,
  busy,
  page,
  more,
  search,
}: {
  url: string;
  params: { guests: number; children: number; radius: number; q: string };
  version: string;
  options: Option[];
  required: number;
  paid: number;
  choice?: Option;
  choose: (room?: Option) => void;
  busy: boolean;
  page: number;
  more: boolean;
  search: (page: number) => void;
}) {
  const [detail, setDetail] = useState<Details>();
  const [loading, setLoading] = useState<number>();
  const [error, setError] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const groups = new Map<number, Option[]>();
  for (const room of options) {
    const group = groups.get(room.propertyId);
    if (group) group.push(room);
    else groups.set(room.propertyId, [room]);
  }
  function focusPanel() {
    requestAnimationFrame(() => {
      host.current?.focus({ preventScroll: true });
      host.current?.scrollIntoView({ block: "start" });
    });
  }
  async function inspect(propertyId: number) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(propertyId);
    setError("");
    choose(undefined);
    try {
      const { data } = await apiClient.get<Details>(url + "/properties/" + propertyId, {
        params,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (data.version !== version || !data.rooms.length) {
        setError("Availability changed. Search again to refresh the rooms.");
        return;
      }
      setDetail(data);
      focusPanel();
    } catch (e) {
      if (controller.signal.aborted) return;
      const message = (e as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
      setError(typeof message === "string" ? message : "Could not load the property. Please try again.");
    } finally {
      if (!controller.signal.aborted) setLoading(undefined);
    }
  }
  const property = detail?.rooms[0];
  return (
    <div className={css.picker} ref={host} tabIndex={-1}>
      {detail && property ? (
        <section className={css.detail}>
          <header>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                choose(undefined);
                setDetail(undefined);
                focusPanel();
              }}
            >
              <ArrowLeft size={16} />
              Back to properties
            </button>
            <span>{distance(property.km)}</span>
          </header>
          <div className={css.overview}>
            <Gallery photos={detail.photos} label={property.title} />
            <div className={css.copy}>
              <small>{[property.type, property.hotelStar].filter(Boolean).join(" · ")}</small>
              <h3>{property.title}</h3>
              <span>
                <MapPin size={15} /> {detail.address || property.area || "Address unavailable"}
              </span>
              {detail.description && <p>{detail.description}</p>}
              {!!detail.amenities.length && <p>{detail.amenities.join(" · ")}</p>}
            </div>
          </div>
          <div className={css.stay}>
            <b>
              {date(detail.checkIn)} to {date(detail.checkOut)}
            </b>
            <span>
              {required} {required === 1 ? "room" : "rooms"} · {params.guests}{" "}
              {params.guests === 1 ? "guest" : "guests"} · {money(paid)} paid
            </span>
          </div>
          <div className={css.rooms}>
            <b>Choose a room for this stay</b>
            {detail.rooms.map((room, i) => {
              const selected = choice === room;
              const title = room.roomCode || room.room;
              return (
                <div className={css.room} data-selected={selected} key={i}>
                  <Gallery photos={room.photos} label={title} />
                  <div className={css.copy}>
                    <h4>{title}</h4>
                    <span>
                      <BedDouble size={16} />
                      {room.beds || room.room} · {room.free} available
                    </span>
                    {room.capacity && (
                      <span>
                        <Users size={15} />
                        Up to {room.capacity} per room
                      </span>
                    )}
                    {room.description && <p>{room.description}</p>}
                    {!!room.amenities.length && <p>{room.amenities.join(" · ")}</p>}
                  </div>
                  <div className={css.select}>
                    <small>Listed stay total</small>
                    <b>{room.listTotal ? money(room.listTotal) : "Rate unavailable"}</b>
                    <button
                      type="button"
                      aria-pressed={selected}
                      aria-label={(selected ? "Selected " : "Select ") + title}
                      disabled={busy}
                      onClick={() => choose(room)}
                    >
                      {selected ? (
                        <>
                          <Check size={16} />
                          Selected
                        </>
                      ) : (
                        "Select room"
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <>
          <b>
            {groups.size
              ? "Available properties (" + groups.size + ")"
              : "No available properties on this page. Try another page, name or radius."}
          </b>
          {error && <p role="alert">{error}</p>}
          {Array.from(groups.entries()).map(([key, rooms]) => {
            const first = rooms[0];
            const prices = rooms.map((room) => room.listTotal).filter((amount) => amount > 0);
            return (
              <button
                type="button"
                key={key}
                className={css.property}
                disabled={busy || loading !== undefined}
                onClick={() => inspect(key)}
              >
                <i>
                  <Hotel size={21} />
                </i>
                <span>
                  <b>{first.title}</b>
                  <span>
                    {[first.type, first.hotelStar, first.area, distance(first.km)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span>
                  <b>
                    {rooms.length} {rooms.length === 1 ? "room option" : "room options"}
                  </b>
                  {prices.length > 0 && <span>From {money(Math.min(...prices))}</span>}
                </span>
                <strong>
                  {loading === key ? "Opening…" : "View rooms"}
                  <ArrowRight size={16} />
                </strong>
              </button>
            );
          })}
          {(more || page > 0) && (
            <nav>
              <button disabled={page === 0 || busy || loading !== undefined} onClick={() => search(page - 1)}>
                Previous
              </button>
              Page {page + 1}
              <button disabled={!more || busy || loading !== undefined} onClick={() => search(page + 1)}>
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
