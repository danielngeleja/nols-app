import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Reach, type DoorPerson } from "@/components/bookings/Door";
import css from "./record.module.css";

const Person = ({
  Icon,
  name,
  who,
  side = "guest",
  children,
}: {
  Icon: LucideIcon;
  name: string;
  who: DoorPerson;
  side?: "guest" | "owner";
  children?: ReactNode;
}) => (
  <div className={css.person} data-side={side}>
    <i aria-hidden>
      <Icon />
    </i>
    <div>
      <h2>{name}</h2>
      <b>{who.name ?? "Not on record"}</b>
      {who.phone || who.email ? (
        <>
          {who.phone ? <span>{who.phone}</span> : null}
          {who.email ? <span>{who.email}</span> : null}
        </>
      ) : (
        <span>No phone or email saved</span>
      )}
      {children}
    </div>
    {who.phone || who.email ? <Reach who={who} label="Call" quiet /> : null}
  </div>
);
export default Person;
