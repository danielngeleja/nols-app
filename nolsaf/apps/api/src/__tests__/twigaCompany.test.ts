import { afterEach, describe, expect, it, vi } from "vitest";
import { ask } from "../lib/twiga";
import { COMPANY_ENTRIES } from "../lib/twiga/registry.company";

afterEach(() => vi.unstubAllEnvs());
const ASKED: Record<string, string[]> = {
  "company-services": ["what services do you offer", "NoLSAF services in general", "what does NoLSAF do?", "what are your services", "what can nolsaf offer", "huduma zenu ni zipi", "NoLSAF inatoa huduma gani?"],
  "why-nolsaf": ["Why do I choose NoLSAF", "why should i choose you", "why nolsaf?", "why should I book with NoLSAF instead of Airbnb", "is nolsaf better than booking.com", "what makes you different", "benefits of using nolsaf", "kwa nini nitumie NoLSAF", "faida za nolsaf", "what makes nolsaf unique"],
  "company-mission": ["mission and vision", "what is your mission", "NoLSAF vision", "what is the purpose of nolsaf", "your goals", "NoLSAF values, mission and vision", "why does nolsaf exist", "dira na dhamira ya nolsaf", "lengo la nolsaf"],
  "company-values": ["what are NoLSAF's values", "core values", "nolsaf values", "what do you stand for", "maadili ya nolsaf"],
  "company-story": ["who founded nolsaf", "who is the founder of NoLSAF", "who is the ceo of nolsaf", "who owns nolsaf", "nolsaf story", "when was nolsaf founded", "nani alianzisha nolsaf"],
  "company-where": ["where does nolsaf operate", "which countries do you operate in", "where are you located", "where are you based?", "where is nolsaf?", "is nolsaf in Kenya", "mpo wapi"],
  "company-work-with-us": ["how can I partner with nolsaf", "I want to invest in nolsaf", "are you hiring", "any jobs?", "careers", "can i work with you", "nafasi za kazi nolsaf"],
};

describe("questions about NoLSAF itself", () => {
  for (const [id, messages] of Object.entries(ASKED)) it.each(messages)(`${id}: %s`, (message) => {
    for (const audience of ["customer", "owner"] as const) expect(ask(message, { audience }).entryId).toBe(id);
  });
  it.each([
    "how much is your service fee", "cancel my booking", "what is included in the room", "why was my payment declined", "where is my booking", "where are you going", "stays in Arusha", "I plan my travel to Zanzibar",
    "room service", "contact customer service", "is the hotel good", "tours in Zanzibar", "why is my property pending", "good hotel in Dar", "where is the property located", "the values shown on my invoice are wrong", "television in the room",
  ])("leaves alone: %s", (message) => {
    for (const audience of ["customer", "owner"] as const) expect(ask(message, { audience }).entryId ?? "").not.toMatch(/^company-|why-nolsaf/);
  });
  it("mentions what is not open yet, only while it is not", () => {
    expect(ask("what services do you offer").text).toContain("not open yet");
    vi.stubEnv("LONG_STAY_OPEN", "1"); vi.stubEnv("EVENT_HIRE_REQUESTS_ENABLED", "true");
    expect(ask("what services do you offer").text).not.toContain("not open yet");
  });
  it("uses no dashes and always the right brand spelling", () => {
    for (const { answer } of COMPANY_ENTRIES) for (const text of [answer.en, answer.sw ?? ""]) {
      expect(text).not.toMatch(/[—–]/);
      expect(text.match(/nolsaf/gi)?.every((name) => name === "NoLSAF") ?? true).toBe(true);
    }
  });

  it("answers why NoLSAF with what only we do, never what every site says", () => {
    const en = String(ask("why nolsaf").text), sw = String(ask("faida za nolsaf", { language: "sw" }).text);
    expect(en).toMatch(/hold your payment until you arrive/);
    expect(en).toMatch(/who holds my money/);
    expect(sw).toMatch(/tunashikilia malipo yako hadi ufike/);
    expect(`${en}${sw}`).not.toMatch(/verified|no surprises|pay your way|speak badly|imehakikiwa|vibaya|—/i);
  });
});
