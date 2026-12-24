import { describe, expect, it } from "vitest";
import { problemKind, problemNote } from "./pageProblem";

const answer = (status: number, error?: string) => ({ response: { status, data: { error } } });

describe("page problem", () => {
  it("tells a missing record from a lost connection", () => {
    expect(problemKind(null)).toBe("missing");
    expect(problemKind(answer(404))).toBe("missing");
    expect(problemKind(answer(403))).toBe("closed");
    expect(problemKind(answer(503))).toBe("offline");
    expect(problemKind(new Error("Network Error"))).toBe("offline");
  });
  it("keeps useful words and drops the rest", () => {
    expect(problemNote(answer(403, "Ask the owner to give you access."))).toBe("Ask the owner to give you access.");
    for (const empty of ["Failed to load booking.", "Booking not found", "user not found", "signup_code_required", "Request failed with status code 500", "HTTP 502", "This application could not be loaded."]) expect(problemNote(null, empty), empty).toBeNull();
    expect(problemNote(answer(500, "column x does not exist"))).toBeNull();
    expect(problemNote(null, "This ride link is invalid.")).toBe("This ride link is invalid.");
  });
});
