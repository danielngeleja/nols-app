// @ts-expect-error The app has no types for Node; this file only runs in tests.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { ASKED_MOST, HELP_TOPICS, findHelp } from "./topics";

const questions = HELP_TOPICS.flatMap((topic) => topic.questions.map((question) => ({ ...question, path: `${topic.key}.${question.key}` })));

it("sends every question to a page a signed-in guest can open", () => {
  const source = readFileSync(new URL("../navigation/AppNavigator.tsx", import.meta.url), "utf8");
  const signedIn = source.slice(0, source.indexOf('<Stack.Screen name="Login"'));
  for (const { path, to } of questions) expect(signedIn, path).toContain(`<Stack.Screen name="${to.screen}"`);
});

it("keeps every question apart and every answer short", () => {
  expect(new Set(questions.map((one) => one.path)).size).toBe(questions.length);
  for (const { path, answer } of questions) expect(answer.length, path).toBeLessThanOrEqual(110);
});

it("finds the questions asked most", () => {
  for (const path of ASKED_MOST) expect(findHelp(path), path).not.toBeNull();
  expect(findHelp("paying.nothing")).toBeNull();
});
