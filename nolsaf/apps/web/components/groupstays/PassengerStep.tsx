"use client";

import { useState } from "react";
import { FileUp, ListChecks, ShieldCheck, Table2, TriangleAlert, Users, X } from "lucide-react";
import { MAX_FILE_BYTES, MAX_PEOPLE, TEMPLATE_CSV, parsePassengers, passengerName, readListFile, type Passenger, type PassengerList } from "@/lib/passengerList";
import { Ask } from "./Parts";
import css from "./group-stays.module.css";

const initials = (p: Passenger) => passengerName(p).split(" ").slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** Names pasted from a spreadsheet or read from a CSV. The file never leaves the guest's device: only the names below are sent. */
export default function PassengerStep({ list, headcount, onChange, onHeadcount }: { list: Passenger[]; headcount: number; onChange: (list: Passenger[]) => void; onHeadcount: (list: Passenger[]) => void }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [over, setOver] = useState(false);

  const add = (found: PassengerList) => {
    if (!found.people.length) { setProblem("We found no names. Put one person on each line."); return; }
    const all = [...list, ...found.people];
    onChange(all.slice(0, MAX_PEOPLE));
    setText("");
    setNote([
      found.tooMany || all.length > MAX_PEOPLE ? `Only the first ${MAX_PEOPLE.toLocaleString("en-US")} people are kept.` : "",
      found.skipped ? `${found.skipped} ${found.skipped === 1 ? "row" : "rows"} had no name and ${found.skipped === 1 ? "was" : "were"} left out.` : "",
      found.badPhones ? `${found.badPhones} phone ${found.badPhones === 1 ? "number" : "numbers"} could not be read. The ${found.badPhones === 1 ? "name is" : "names are"} kept.` : "",
    ].filter(Boolean).join(" "));
  };
  const clear = () => { setProblem(""); setNote(""); };
  const read = async (file?: File) => {
    if (!file) return;
    clear();
    try { add(parsePassengers(await readListFile(file))); } catch (error) { setProblem(error instanceof Error ? error.message : "We could not read this file."); }
  };
  const template = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "nolsaf-group-list.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <Ask Icon={ListChecks} title="Add the names" hint="Paste from Excel or WhatsApp, one person on each line." done={list.length > 0}>
        <div className={css.drop} data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
          <textarea aria-label="Names" value={text} maxLength={MAX_FILE_BYTES} onChange={(e) => { setText(e.target.value); setProblem(""); }} placeholder={"Asha Mushi, 0712 345 678\nJuma Lema"} className={css.input} />
          <div className={css.dropFoot}>
            <button type="button" className={css.solid} disabled={!text.trim()} onClick={() => { clear(); add(parsePassengers(text)); }}>Add names</button>
            <label className={css.plain}><FileUp aria-hidden />CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv" aria-label="Choose a CSV file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} /></label>
            <button type="button" className={css.plain} onClick={template}><Table2 aria-hidden />Template</button>
          </div>
        </div>
        {problem ? <p role="alert" className={css.wrong}><TriangleAlert aria-hidden /><span>{problem}</span></p> : null}
        <p className={css.safe}><ShieldCheck aria-hidden /><span>Your file stays on your device. Only the names listed here are sent, and the owner you choose sees them after your deposit is paid.</span></p>
      </Ask>

      {list.length ? (
        <Ask Icon={Users} title="On the list" done={list.length === headcount} aside={<button type="button" className={css.link} onClick={() => { onChange([]); clear(); }}>Clear all</button>}>
          <div className={css.meter}><div><i style={{ width: `${Math.min(100, (list.length / Math.max(1, headcount)) * 100)}%` }} /></div><b>{list.length} of {people(headcount)}</b></div>
          {list.length > headcount ? <p className={css.told}>The list is longer than your group. <button type="button" className={css.link} onClick={() => onHeadcount(list)}>Make the group {people(list.length)}</button></p> : null}
          {note ? <p className={css.told}>{note}</p> : null}
          <ul className={css.people}>
            {list.map((p, i) => (
              <li key={i}>
                <i aria-hidden>{initials(p)}</i><b>{passengerName(p)}</b><small>{p.phone ?? ""}</small>
                <button type="button" aria-label={`Remove ${passengerName(p)}`} onClick={() => onChange(list.filter((_, k) => k !== i))}><X aria-hidden /></button>
              </li>
            ))}
          </ul>
        </Ask>
      ) : null}
    </div>
  );
}
