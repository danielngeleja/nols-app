"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { ExternalLink, MapPin } from "lucide-react";
import { inWords, storyParts, type EventBasics } from "@/lib/eventStays";
import { kindLine, kindOf } from "@/lib/eventScene";
import EventScene from "./EventScene";
import css from "./story.module.css";

/** What the event is, told once: its own words when there are some, a plain true line when there are none. */
export default function Story({ event, region, country, today, boxRef }: { event: Pick<EventBasics, "name" | "story" | "officialUrl" | "startsOn" | "endsOn" | "expected">; region: string | null; country: string | null; today: string; boxRef?: Ref<HTMLElement> }) {
  const scene = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!scene.current) return;
    const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); watch.disconnect(); } }, { threshold: 0.35 });
    watch.observe(scene.current);
    return () => watch.disconnect();
  }, []);
  const kind = kindOf(event.name, inWords(event.story));
  const told = storyParts(event.story) ?? {
    // The name, the place and the day already stand in the picture, so they are not said again.
    lead: event.startsOn ? kindLine[kind] : "The dates are still to come. This page will have them first.",
    rest: "",
  };
  return (
    <div className={css.box}><section ref={boxRef} className={css.story} data-seen={seen || undefined}>
      <div ref={scene} className={css.scene}><EventScene kind={kind} region={region} today={today} startsOn={event.startsOn} endsOn={event.endsOn} /></div>
      <div className={css.words}>
        <h2>About {event.name}</h2>
        {told.lead ? <p className={css.lead}>{told.lead}</p> : null}
        {told.rest ? <p className={css.rest}>{told.rest}</p> : null}
        {event.officialUrl ? <a href={event.officialUrl} target="_blank" rel="noopener noreferrer nofollow">Official event site<ExternalLink aria-hidden /></a> : null}
      </div>
      {region ? <p className={css.place}><MapPin aria-hidden /><b>{region}</b>{country ? <span>{country}</span> : null}</p> : null}
    </section></div>
  );
}
