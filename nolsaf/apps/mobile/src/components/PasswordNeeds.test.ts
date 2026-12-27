import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ StyleSheet: { create: (s: unknown) => s }, View: "View", Text: "Text" }));
vi.mock("./AppText", () => ({ AppText: "Text" }));
vi.mock("../theme", () => ({ colors: { brand: {} }, spacing: {} }));
import { passwordNeeds } from "./PasswordNeeds";

describe("what a password still needs", () => {
  it("names each missing rule and nothing when all are met", () => {
    expect(passwordNeeds("Abcdef1!")).toEqual([]);
    expect(passwordNeeds("abc")).toEqual(["8 to 12 characters", "upper and lower case", "a number", "a symbol"]);
    expect(passwordNeeds("Abcdefghijk1!")).toEqual(["8 to 12 characters"]);
  });
});
