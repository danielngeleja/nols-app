"use client";

/**
 * Twiga before the first question. Six named topics sit in the green header and
 * the open one is a white tab that glides along and runs into the card below.
 * Stays opens on the trip finder; the other topics open on their questions.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, CalendarCheck2, CarFront, Compass, Headphones, Home, KeyRound, KeySquare, PartyPopper, UserRound, Wallet } from "lucide-react";
import type { TopicIcon, TwigaTopic } from "@/lib/twigaTopics";
import { placeLabel, USUAL_PLACES, type TripPick } from "@/lib/twigaFinder";
import TripFinder from "./TripFinder";

const ICONS: Record<TopicIcon, typeof Home> = {
  stay: Home, booking: CalendarCheck2, payment: Wallet, tour: Compass, transport: CarFront, host: KeyRound, account: UserRound, home: KeySquare, event: PartyPopper,
};

/** One line that rises word by word each time the topic changes. */
export function TwigaHeadline({ text }: { text: string }) {
  return (
    <span className="twg-headline" key={text}>
      <span className="sr-only">{text}</span>
      {text.split(" ").map((word, i) => <span key={i} aria-hidden className="twg-word" style={{ animationDelay: `${i * 45}ms` }}>{word}</span>)}
    </span>
  );
}

/** Where stays really are, most first. */
function usePlaces(apiBase: string) {
  const [places, setPlaces] = useState<Array<{ name: string; count: number | null }>>(() => USUAL_PLACES.map((name) => ({ name, count: null })));
  useEffect(() => {
    let on = true;
    fetch(`${apiBase}/api/chatbot/mentions?q=`, { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const live = (Array.isArray(data?.regions) ? data.regions : []).filter((row: any) => row?.name)
          .map((row: any) => ({ name: placeLabel(String(row.name)), count: Number(row.count) || null }));
        if (on && live.length) setPlaces(live);
      })
      .catch(() => {});
    return () => { on = false; };
  }, [apiBase]);
  return places;
}

export default function TwigaWelcome({ topics, openId, onOpen, onAsk, onDraft, apiBase }: {
  topics: TwigaTopic[];
  openId: string;
  onOpen: (id: string) => void;
  onAsk: (question: string) => void;
  onDraft: (text: string) => void;
  apiBase: string;
}) {
  const [back, setBack] = useState(false);
  const [pick, setPick] = useState<TripPick>({ where: null, when: null, who: null });
  const places = usePlaces(apiBase);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const index = Math.max(0, topics.findIndex((topic) => topic.id === openId));
  const open = topics[index];

  const go = (next: number) => {
    setBack(next < index);
    onOpen(topics[next].id);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + topics.length) % topics.length;
    go(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="twg-welcome">
      <div className="twg-tabs" role="tablist" aria-label="Topics" onKeyDown={onKeyDown} style={{ "--at": index, "--of": topics.length } as React.CSSProperties}>
        <i className="twg-glide" aria-hidden />
        {topics.map((topic, i) => {
          const Icon = ICONS[topic.icon];
          return (
            <button key={topic.id} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={`twg-tab-${topic.id}`}
              aria-selected={i === index} aria-controls="twg-body" tabIndex={i === index ? 0 : -1} className="twg-tab" onClick={() => go(i)}>
              <Icon aria-hidden />
              <span>{topic.label}</span>
            </button>
          );
        })}
      </div>

      <div className={`twg-body${back ? " is-back" : ""}`} id="twg-body" role="tabpanel" aria-labelledby={`twg-tab-${open.id}`} key={open.id}>
        {open.finder && <TripFinder places={places} thisStay={open.finder === "this"} pick={pick} onPick={setPick} onAsk={onAsk} onDraft={onDraft} />}
        {open.questions.map((question, i) => (
          <button key={question} type="button" className="twg-question" style={{ animationDelay: `${i * 45}ms` }} onClick={() => onAsk(question)}>
            <span>{question}</span>
            <ArrowUpRight aria-hidden />
          </button>
        ))}
      </div>

      <button type="button" className="twg-person" onClick={() => onAsk("I would like to talk to a person")}>
        <Headphones aria-hidden />Talk to a person
      </button>
    </div>
  );
}
