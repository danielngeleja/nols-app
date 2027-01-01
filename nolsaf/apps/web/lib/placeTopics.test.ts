import { describe, expect, it } from "vitest";
import { placeTopic } from "./placeTopics";

describe("placeTopic", () => {
  it.each([
    ["Laundry service", "services"], ["Laundry area", "rooms"], ["On-site shop", "services"], ["Near shops", "arrive"], ["All-weather road", "arrive"], ["Garden or courtyard", "relax"], ["Sports court", "relax"],
    ["Electric fence", "safety"], ["Security guard", "safety"], ["Own LUKU meter", "supply"], ["Fibre internet ready", "supply"], ["Kitchenette", "rooms"], ["Servant quarter (DSQ)", "rooms"], ["Something new", "rooms"],
  ])("%s goes to %s", (item, topic) => expect(placeTopic(item, new Set())).toBe(topic));
  it("keeps bathroom things in the bathroom", () => expect(placeTopic("Water heater", new Set(["Water heater"]))).toBe("bath"));
});
