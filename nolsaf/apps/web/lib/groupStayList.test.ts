import { expect, it } from "vitest";
import type { Passenger } from "./passengerList";
import { keepGroupList, takeGroupList } from "./groupStayList";

const box = () => { const all = new Map<string, string>(); return { getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v), removeItem: (k: string) => void all.delete(k) }; };
const people = [{ firstname: "Asha", lastname: "Sample" }] as Passenger[];

it("comes back once after sign in, then is gone", () => {
  const store = box();
  keepGroupList(people, store, 1000);
  expect(takeGroupList(store, 2000)).toEqual(people);
  expect(takeGroupList(store, 2000)).toBeNull();
});

it("tells an empty list from no visit to sign in", () => {
  const store = box();
  keepGroupList([], store, 1000);
  expect(takeGroupList(store, 2000)).toEqual([]);
});

it("is dropped after two hours or when broken", () => {
  const store = box();
  keepGroupList(people, store, 0);
  expect(takeGroupList(store, 7_200_000)).toBeNull();
  expect(store.getItem("nolsaf:group-list")).toBeNull();
  for (const bad of ["{", '{"at":0,"people":"x"}']) { store.setItem("nolsaf:group-list", bad); expect(takeGroupList(store, 1)).toBeNull(); }
});
