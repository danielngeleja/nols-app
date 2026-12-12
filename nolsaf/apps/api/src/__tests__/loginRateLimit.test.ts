import express from "express";
import request from "supertest";
import { expect, it } from "vitest";
import { limitLoginAttempts } from "../middleware/rateLimit";

it("returns the actual retry deadline when password attempts are limited", async () => {
  const app = express();
  app.post("/login", limitLoginAttempts, (_req, res) => res.status(401).json({ error: "Invalid credentials" }));
  for (let i = 0; i < 10; i++) expect((await request(app).post("/login")).status).toBe(401);
  const limited = await request(app).post("/login");
  expect(limited.status).toBe(429); expect(limited.body.code).toBe("LOGIN_RATE_LIMITED");
  expect(limited.body.cooldownUntil).toBeGreaterThan(Date.now());
  expect(limited.body.retryAfterSeconds).toBeGreaterThan(0);
  expect(limited.body.retryAfterSeconds).toBeLessThanOrEqual(900);
  expect(Math.abs(limited.body.retryAfterSeconds - Math.ceil((limited.body.cooldownUntil - Date.now()) / 1000))).toBeLessThanOrEqual(1);
  const again = await request(app).post("/login");
  expect(again.body.cooldownUntil).toBe(limited.body.cooldownUntil);
});
