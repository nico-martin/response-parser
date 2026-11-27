import assert from "node:assert/strict";
import type { Message } from "@huggingface/transformers";
import { chromium } from "playwright";

import { MODELS, MODEL_ORDER, PROMPTS, SYSTEM_PROMPT } from "../src/models";
import type { Model } from "../src/models";
import type { Assistant } from "../src/protocol";
import type { Tool, ToolResult } from "../src/tools";
import { TOOLS } from "../src/tools";

const selectedModel = process.env.VERIFY_MODEL as Model | undefined;
if (selectedModel && !Object.hasOwn(MODELS, selectedModel)) throw new Error(`Unknown model: ${selectedModel}`);

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL ?? "chrome",
  headless: !process.argv.includes("--headed"),
  args: ["--enable-unsafe-webgpu"],
});
try {
  const page = await browser.newPage();
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  // tsx preserves local function names using this helper, which Playwright's serialized callback needs too.
  await page.addInitScript("globalThis.__name = (value) => value");
  page.on("console", (entry) => {
    if (entry.text().startsWith("[verify]") || entry.type() === "assert" || entry.type() === "error") {
      console.log(entry.text());
    }
  });
  const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:4175").origin;
  const probe = `${origin}/__verify`;
  // Run inference without mounting the app or opening a Vite hot-reload connection.
  await page.route(probe, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>WebGPU verification</title>" }));
  await page.goto(probe);
  const result = await page.evaluate(async ({ models, system, tools, extraPrompts }) => {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (!await gpu?.requestAdapter()) throw new Error("WebGPU is unavailable in this browser.");
    const inferencePath = "/src/inference.ts";
    const { createInference } = await import(/* @vite-ignore */ inferencePath) as typeof import("../src/inference");
    const replyPath = "/src/reply.ts";
    const { reply } = await import(/* @vite-ignore */ replyPath) as typeof import("../src/reply");
    const inference = createInference();
    const initial: Message[] = [
      { role: "system", content: system },
      { role: "user", content: "Roll two six-sided dice and add them up." },
    ];
    let history = initial;
    const outcomes = [];
    for (const model of models) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12 * 60 * 1000);
      const signal = controller.signal;
      const call = async (messages: typeof history, available: Tool[], thinking: boolean) => {
        let raw = "";
        const response = await inference.generate({ model, messages, tools: available, thinking }, (event) => {
            if (event.type === "raw") raw += event.text;
            if (event.type === "replace_raw") raw = event.raw;
          }, signal);
        return { ...response, raw };
      };
      try {
        let milestone = -1;
        await inference.load(model, (event) => {
          if (event.type === "progress") {
            const bucket = Math.floor((event.progress ?? 0) / 25);
            if (bucket > milestone) {
              milestone = bucket;
              console.log(`[verify] ${model}: loading ${bucket * 25}%`);
            }
          }
        }, signal);
        console.log(`[verify] ${model}: generating tool call`);
        const first = await call(initial, tools, true);
        const tool = { role: "tool", name: "roll_dice", content: '{"rolls":[3,5],"total":8}' };
        const results = [...initial, { ...first.message, content: first.message.content ?? "" }, tool];
        console.log(`[verify] ${model}: generating follow-up`);
        const followup = first.message.tool_calls?.length ? await call(results, tools, true) : first;
        console.log(`[verify] ${model}: generating with thinking off and previous model history`);
        const off = await call([...history, { role: "user", content: "Say hello in one short sentence." }], [], false);
        history = [...results, { ...followup.message, content: followup.message.content ?? "" }];
        const calculatorSteps: Assistant[] = [];
        const calculatorResults: ToolResult[][] = [];
        let time;
        if (extraPrompts) {
          console.log(`[verify] ${model}: ${extraPrompts.calculator}`);
          await reply([initial[0], { role: "user", content: extraPrompts.calculator }], tools,
            async (thread, available) => {
              const step = await call(thread, available, true);
              calculatorSteps.push(step.message);
              return step.message;
            }, (results) => calculatorResults.push(results));
          console.log(`[verify] ${model}: ${extraPrompts.time}`);
          time = await call([initial[0], { role: "user", content: extraPrompts.time }], tools, true);
        }
        outcomes.push({ model, first, followup, off, calculatorSteps, calculatorResults, time });
      } finally {
        clearTimeout(timeout);
      }
    }
    await inference.dispose();
    return outcomes;
  }, {
    models: selectedModel ? [selectedModel] : MODEL_ORDER, system: SYSTEM_PROMPT, tools: TOOLS,
    extraPrompts: process.argv.includes("--all-prompts") ? { calculator: PROMPTS[0].text, time: PROMPTS[2].text } : null,
  });
  assert.deepEqual(workers, [], "Inference should run on the main thread");
  for (const { model, first, followup, off, calculatorSteps, calculatorResults, time } of result) {
    console.log(JSON.stringify({ model, first, followup, off, calculatorSteps, calculatorResults, time }, null, 2));
    assert.equal(first.message.tool_calls?.[0]?.function.name, "roll_dice");
    assert.deepEqual(first.message.tool_calls?.[0]?.function.arguments, { sides: 6, count: 2 });
    assert.match(followup.message.content ?? "", /8|eight/i);
    assert(off.message.content);
    assert.equal(off.message.reasoning_content, undefined);
    if (time) {
      // Qwen3 can batch both calls or finish the last addition without a tool.
      const calls = calculatorSteps.flatMap((step) => step.tool_calls ?? []);
      assert(calls.length === 2 || (model === "qwen" && calls.length === 1));
      if (model !== "qwen") {
        assert.equal(calculatorSteps.length, 3);
        assert.deepEqual(calculatorResults, [[{ result: 391 }], [{ result: 395 }]]);
      }
      const operations = [
        { operator: "*", operands: [17, 23], result: 391 },
        { operator: "+", operands: [4, 391], result: 395 },
      ].slice(0, calls.length);
      assert.deepEqual(calls.map(({ function: { name, arguments: { a, b, operator } } }) => ({
        name, operator, operands: [a, b].map(Number).sort((a, b) => a - b),
      })), operations.map(({ operator, operands }) => ({ name: "calculator", operator, operands })));
      assert.deepEqual(calculatorResults.flat(), operations.map(({ result }) => ({ result })));
      assert.match(calculatorSteps.at(-1)?.content ?? "", /\b395\b/);
      assert.equal(time.message.tool_calls?.[0]?.function.name, "get_current_time");
      assert.equal(time.message.tool_calls?.[0]?.function.arguments.timezone, "Asia/Tokyo");
    }
  }
} finally {
  await browser.close();
}
