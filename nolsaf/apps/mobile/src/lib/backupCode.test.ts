import { expect, it } from "vitest";

import { backupCodeInput } from "./backupCode";

it("adds the dash of a backup code and lets it be deleted", () => {
  expect(backupCodeInput("ab2d")).toBe("AB2D");
  expect(backupCodeInput("ab2de")).toBe("AB2D-E");
  expect(backupCodeInput(" ab2d-ef7h ")).toBe("AB2D-EF7H");
  expect(backupCodeInput("AB2D-")).toBe("AB2D");
  expect(backupCodeInput("AB2DEF7H99")).toBe("AB2D-EF7H");
});
