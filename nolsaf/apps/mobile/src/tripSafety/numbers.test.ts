import { describe, expect, it } from "vitest";

import { emergencyNumbers } from "./numbers";

const at = (label: string, phone: string) => ({ country: "Tanzania", label, phone });

describe("emergency numbers", () => {
  it("are there before the server answers", () => {
    expect(emergencyNumbers().map((n) => n.phone)).toEqual(["112", "114", "115", "190"]);
    expect(emergencyNumbers([])).toHaveLength(4);
  });
  it("follow the server, and never lose the police", () => {
    expect(emergencyNumbers([at("Emergency / Police", "999"), at("Fire and rescue", "114")])).toEqual([{ kind: "police", name: "Police", phone: "999" }, { kind: "fire", name: "Fire", phone: "114" }]);
    expect(emergencyNumbers([at("Ambulance", "115")]).map((n) => n.phone)).toEqual(["112", "115"]);
  });
});
