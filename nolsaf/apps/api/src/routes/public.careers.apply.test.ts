import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { create, job } = vi.hoisted(() => ({ create: vi.fn(), job: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { job: { findUnique: job }, jobApplication: { create } } }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitPublicCareerApply: (_q: unknown, _s: unknown, next: () => void) => next() }));
import router from "./public.careers.apply.js";

const app = express().use(express.json(), router);
const good: Record<string, string> = {
  jobId: "3", fullName: "Asha Juma", email: "asha@example.com", phone: "+255700000000", region: "Arusha", district: "Meru", nationality: "Tanzania",
  languages: '["Kiswahili"]', coverLetter: "word ".repeat(70).trim(), agentApplicationData: '{"specializations":["Safari Tours"]}',
};
function send(changes: Record<string, string | string[]> = {}, file?: { bytes: Buffer; name: string; type: string }) {
  let form = request(app).post("/");
  for (const [key, value] of Object.entries({ ...good, ...changes })) for (const one of [value].flat()) form = form.field(key, one);
  return file ? form.attach("resume", file.bytes, { filename: file.name, contentType: file.type }) : form;
}

describe("POST /careers/apply with hostile input", () => {
  beforeEach(() => {
    job.mockReset().mockResolvedValue({ id: 3, status: "ACTIVE" });
    create.mockReset().mockResolvedValue({ id: 1, job: null });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("saves an ordinary application", async () => {
    expect((await send({}, { bytes: Buffer.from("%PDF-1.7 cv"), name: "Asha CV.pdf", type: "application/pdf" })).status).toBe(201);
    expect(create.mock.calls[0][0].data).toMatchObject({ jobId: 3, fullName: "Asha Juma", resumeFileName: "Asha CV.pdf", agentApplicationData: { specializations: ["Safari Tours"] } });
  });

  it("never lets an applicant choose their own account settings", async () => {
    await send({ agentApplicationData: '{"specializations":["Safari Tours"],"bio":"<img src=x onerror=alert(1)>Guide","status":"ACTIVE","maxActiveRequests":9999,"isAvailable":true,"level":"PLATINUM"}' });
    const saved = create.mock.calls[0][0].data.agentApplicationData;
    expect(saved).toMatchObject({ specializations: ["Safari Tours"], bio: "Guide" });
    for (const ours of ["status", "maxActiveRequests", "isAvailable", "level"]) expect(saved).not.toHaveProperty(ours);
  });

  it("takes tags and hidden characters out of the text", async () => {
    await send({ fullName: "Asha <script>x</script><a href=https://fake.example ", referredBy: "J\u202Eohn" });
    const { data } = create.mock.calls[0][0];
    expect(data.fullName).not.toContain("<");
    expect(data.referredBy).toBe("John");
  });

  it.each([
    ["a field sent twice", { fullName: ["a", "b"] }],
    ["a field sent as an object", { "email[contains]": "x", email: [] as string[] }],
    ["a very long name", { fullName: "x".repeat(5000) }],
    ["an email with a line break", { email: "a@b.com\r\nBcc: c@d.com" }],
    ["a phone with a command", { phone: "0700; rm -rf /" }],
  ])("refuses %s", async (_what, changes) => {
    expect((await send(changes)).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it.each(["1 OR 1=1", "abc", "-1", "3.5"])("does not look up job %j", async (jobId) => {
    expect((await send({ jobId })).status).toBe(404);
    expect(job).not.toHaveBeenCalled();
  });

  it("refuses a program dressed as a CV, with a plain answer", async () => {
    for (const file of [{ bytes: Buffer.from("MZ program"), name: "cv.pdf", type: "application/pdf" }, { bytes: Buffer.from("MZ"), name: "cv.exe", type: "application/octet-stream" }]) {
      const answer = await send({}, file);
      expect(answer.status).toBe(400);
      expect(answer.body.error).toMatch(/PDF/);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps database messages away from strangers", async () => {
    create.mockRejectedValue(new Error("Unknown column `secret_table`.`x`"));
    const answer = await send();
    expect(answer.status).toBe(500);
    expect(JSON.stringify(answer.body)).not.toContain("secret_table");
  });
});
