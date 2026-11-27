import assert from "node:assert/strict";
import { test } from "node:test";

import type { Message } from "@huggingface/transformers";

import type { Assistant } from "../src/protocol";
import { reply } from "../src/reply";
import { runTool, TOOLS } from "../src/tools";
test("calculator performs one operation on two finite numbers", () => {
  assert.deepEqual(runTool("calculator", { a: 17, b: 23, operator: "*" }), { result: 391 });
  assert.deepEqual(runTool("calculator", { a: 391, b: 4, operator: "+" }), { result: 395 });
  assert.deepEqual(runTool("calculator", { a: -1.5, b: 2, operator: "-" }), { result: -3.5 });
  assert.deepEqual(runTool("calculator", { a: 5, b: 2, operator: "/" }), { result: 2.5 });
});

test("calculator rejects invalid operands, unsupported operators, and nonfinite results", () => {
  for (const args of [
    { expression: "17 * 23 + 4" },
    { a: 17, operator: "*" },
    { a: "17", b: 23, operator: "*" },
    { a: NaN, b: 23, operator: "*" },
    { a: Infinity, b: 23, operator: "*" },
    { a: 17, b: 23, operator: "**" },
    { a: 17, b: 23, operator: "constructor" },
    { a: Number.MAX_VALUE, b: 2, operator: "*" },
  ]) {
    assert("error" in runTool("calculator", args));
  }
  assert.deepEqual(runTool("calculator", { a: 5, b: 0, operator: "/" }), { error: "Cannot divide by zero." });
});

test("dice accepts bounded integers and returns rolls and their sum", () => {
  const result = runTool("roll_dice", { sides: 6, count: 12 });
  assert("rolls" in result);
  assert.equal(result.rolls.length, 12);
  assert(result.rolls.every((value) => value >= 1 && value <= 6 && Number.isInteger(value)));
  assert.equal(result.total, result.rolls.reduce((a, b) => a + b, 0));
  for (const args of [{ sides: "6", count: 2 }, { sides: 6, count: 1.5 }, { sides: 1, count: 2 }, { sides: 6, count: 101 }, {}]) {
    assert("error" in runTool("roll_dice", args));
  }
});

test("time validates timezone and returns local hours and minutes", () => {
  const result = runTool("get_current_time", { timezone: "Asia/Tokyo" });
  assert("time" in result);
  assert.match(result.time, /^(?:[01]\d|2[0-3]):[0-5]\d$/);
  assert.equal(result.timezone, "Asia/Tokyo");
  assert("error" in runTool("get_current_time", { timezone: "Not/a_timezone" }));
  assert("error" in runTool("get_current_time", { timezone: "+05:30" }));
});

test("unknown and disabled tools return errors", () => {
  assert("error" in runTool("constructor", {}));
  assert("error" in runTool("calculator", { a: 2, b: 2, operator: "+" }, []));
  assert("error" in runTool("calculator", Object.create({ a: 2, b: 2, operator: "+" })));
});

test("tool errors go back to the model until it returns a final answer", async () => {
  const messages: Message[] = [{ role: "user", content: "Question" }];
  const call: Assistant = {
    role: "assistant", content: "",
    tool_calls: [{ type: "function", function: { name: "unknown", arguments: {} } }],
  };
  const final: Assistant = { role: "assistant", content: "Final answer" };
  let rounds = 0;
  const answer = await reply(messages, TOOLS, async (history, available) => {
    assert.equal(available, TOOLS);
    if (rounds > 0) {
      assert.equal(history.at(-1)?.role, "tool");
      assert.match(String(history.at(-1)?.content), /"error"/);
    }
    return rounds++ < 4 ? call : final;
  }, (results) => assert("error" in results[0]));
  assert.equal(rounds, 5);
  assert.equal(answer, final);
  assert.equal(messages.length, 10);
});
