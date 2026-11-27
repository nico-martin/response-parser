import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { AutoTokenizer, ModelRegistry, Tensor, TextGenerationPipeline, TextStreamer } from "@huggingface/transformers";
import type { Message } from "@huggingface/transformers";

import { MODELS, MODEL_ORDER, PROMPTS, SYSTEM_PROMPT } from "../src/models";
import type { Model } from "../src/models";
import type { Assistant, Step } from "../src/protocol";
import { reply } from "../src/reply";
import { TOOLS } from "../src/tools";
import { applyRegion, emptyStep } from "../src/utils/steps";

const fixtures = {
  lfm: "I should roll two dice.</think>\n<tool_call>\n<function=roll_dice>\n<parameter=sides>6</parameter>\n<parameter=count>2</parameter>\n</function>\n</tool_call><|im_end|>",
  gemma: "<|channel>thought\nCall roll_dice with two six-sided dice.<channel|><|tool_call>call:roll_dice{count:2,sides:6}<tool_call|><eos>",
  qwen: qwenCall("Roll two six-sided dice.", "roll_dice", { sides: 6, count: 2 }),
};

const initial: Message[] = [
  { role: "system", content: SYSTEM_PROMPT },
  { role: "user", content: "Roll two six-sided dice and add them up." },
];
const parsed: Message[] = [];
const examples: Partial<Record<Model, Step[]>> = {};
const tokenizers = await Promise.all(Object.values(MODELS).map(({ id }) => AutoTokenizer.from_pretrained(id)));

function qwenCall(thought: string, name: string, args: Record<string, unknown>) {
  return `<think>\n${thought}\n</think>\n\n<tool_call>\n${JSON.stringify({ name, arguments: args })}\n</tool_call><|im_end|>`;
}

function calculatorFixture(model: Model, thought: string, a: number, b: number, operator: string) {
  if (model === "lfm") {
    return `${thought}</think><tool_call>\n<function=calculator>\n<parameter=a>${a}</parameter>\n<parameter=b>${b}</parameter>\n<parameter=operator>${operator}</parameter>\n</function>\n</tool_call><|im_end|>`;
  }
  if (model === "qwen") return qwenCall(thought, "calculator", { a, b, operator });
  return `<|channel>thought\n${thought}<channel|><|tool_call>call:calculator{a:${a},b:${b},operator:<|"|>${operator}<|"|>}<tool_call|><eos>`;
}

for (const [index, key] of MODEL_ORDER.entries()) {
  const { id, label } = MODELS[key];
  const tokenizer = tokenizers[index];
  const files = await ModelRegistry.get_pipeline_files("text-generation", id, {
    device: "webgpu", dtype: "q4f16",
  });
  assert(files.some((file) => file.endsWith("_q4f16.onnx")));
  assert(!files.some((file) => /vision_encoder|audio_encoder/.test(file)));
  const config = await (await fetch(`https://huggingface.co/${id}/raw/main/tokenizer_config.json`)).json();
  assert.deepEqual(tokenizer.response_template, config.response_template);

  const options = { tools: TOOLS, add_generation_prompt: true, tokenize: false, enable_thinking: true } as const;
  const prompt = tokenizer.apply_chat_template(initial, options);
  const decodeOptions = { skip_special_tokens: false, clean_up_tokenization_spaces: false };
  const expectedIds = tokenizer.encode(prompt, { add_special_tokens: false });
  const prefix = tokenizer.decode(expectedIds, decodeOptions);
  const parser = tokenizer.get_response_parser({ prefix, tools: TOOLS });
  const events = [...parser.initial_events];
  let raw = "";
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true, ...decodeOptions,
    callback_function(chunk) {
      raw += chunk;
      events.push(...parser.feed(chunk));
    },
  });
  let completion = tokenizer.encode(fixtures[key], { add_special_tokens: false }).map(BigInt);
  const model = {
    async generate({ input_ids, streamer: stream }: { input_ids: Tensor; streamer?: TextStreamer }) {
      const ids = input_ids.tolist()[0] as bigint[];
      assert.deepEqual(ids, expectedIds.map(BigInt));
      if (stream) {
        stream.put([ids]);
        for (const token of completion) stream.put([[token]]);
        stream.end();
      }
      const row = [...ids, ...completion];
      return new Tensor("int64", BigInt64Array.from(row), [1, row.length]);
    },
    _prepare_generation_config: () => ({ eos_token_id: Number(completion.at(-1)) }),
  };
  // Use the real pipeline pre/post-processing with known tokens in place of the GPU model.
  const generate = new TextGenerationPipeline({
    task: "text-generation", tokenizer, model: model as unknown as TextGenerationPipeline["model"],
  });
  const output = await generate(initial, { tools: TOOLS, streamer, tokenizer_encode_kwargs: { enable_thinking: true } });
  const message = output[0].generated_text.at(-1)!;
  const [streamed, finalEvents] = parser.finalize();
  events.push(...finalEvents);
  assert.deepEqual({ role: "assistant", content: "", ...streamed }, message);
  assert.equal(raw, tokenizer.decode(completion, decodeOptions));
  assert(events.some((event) => event.type === "region_close" && event.field === "tool_calls"));
  assert.deepEqual(message.tool_calls, [
    { type: "function", function: { name: "roll_dice", arguments: { sides: 6, count: 2 } } },
  ]);
  if (key === "lfm") {
    const untyped = tokenizer.parse_response(raw, { prefix });
    assert.deepEqual(untyped.tool_calls?.[0].function.arguments, { sides: "6", count: "2" });
  }
  const offOptions = { ...options, enable_thinking: false };
  const withoutThinking = tokenizer.apply_chat_template(initial, offOptions);
  assert.notEqual(withoutThinking, prompt);
  parsed.push(message);
  const steps: Step[] = [];
  const calcThread = [initial[0], { role: "user", content: PROMPTS[0].text }];
  await reply(calcThread, TOOLS, async (thread, tools) => {
    const round = steps.length;
    const calcPrefix = tokenizer.apply_chat_template(thread, { ...options, tools });
    const result = round > 0 ? JSON.parse(String(thread.at(-1)?.content)).result as number : undefined;
    let text: string;
    if (round === 0) {
      const thought = key === "lfm" ? "Multiply 17 and 23 first." : "Multiplication comes before addition.";
      text = calculatorFixture(key, thought, 17, 23, "*");
    } else if (round === 1 && result === 391) {
      text = calculatorFixture(key, `Now add 4 to ${result}.`, result, 4, "+");
    } else {
      assert.equal(result, 395);
      const answers = {
        lfm: "The sum is 395.</think>17 × 23 + 4 = **395**.<|im_end|>",
        gemma: "Multiplying gives 391. Adding 4 gives **395**.<turn|>",
        qwen: "<think>\nBoth operations are done.\n</think>\n\nThe answer is **395**.<|im_end|>",
      };
      text = answers[key];
    }
    const calcParser = tokenizer.get_response_parser({ prefix: calcPrefix, tools });
    const liveEvents = [...calcParser.initial_events, ...calcParser.feed(text)];
    const [message, doneEvents] = calcParser.finalize();
    const assistant = { role: "assistant", content: "", ...message } as Assistant;
    const args = assistant.tool_calls?.[0]?.function.arguments;
    const casts = key === "lfm" && args
      ? ["a", "b"].map((name) => ({ callIndex: 0, key: name, from: String(args[name]), to: "number" as const }))
      : [];
    steps.push({
      ...[...liveEvents, ...doneEvents].reduce(applyRegion, { ...emptyStep(), raw: text }),
      message: assistant, done: true, casts,
    });
    return assistant;
  }, (results) => { steps.at(-1)!.results = results; });
  assert.deepEqual(steps.map(({ results }) => results), [[{ result: 391 }], [{ result: 395 }], []]);
  examples[key] = steps;
  console.log(`  Calculator: multiplication → addition → answer using both returned results.`);
  console.log(`${label}: ${files.filter((file) => file.includes("onnx/")).join(", ")}`);
  console.log(`  Pipeline, streamer, raw template, and typed arguments verified with fixture tokens.`);
  if (key === "gemma") {
    const malformed = "<|tool_call>call:roll_dice{count:}";
    assert.throws(() => tokenizer.parse_response(malformed, { prefix, tools: TOOLS }));
    completion = tokenizer.encode(malformed, { add_special_tokens: false }).map(BigInt);
    const [fallback] = await generate(initial, { tools: TOOLS, tokenizer_encode_kwargs: { enable_thinking: true } });
    const message = fallback.generated_text.at(-1);
    assert.equal(message?.role, "assistant");
    assert.match(message.content as string, /\{count:\}/);
    assert.equal(message.tool_calls, undefined);
    console.log("  Malformed call fell back to plain content (expected pipeline warning above).");
  }
}

for (const tokenizer of tokenizers) {
  for (const message of parsed) {
    const tool: Message = { role: "tool", name: "roll_dice", content: '{"rolls":[3,5],"total":8}' };
    const options = { tokenize: false, add_generation_prompt: true, tools: TOOLS, enable_thinking: true } as const;
    const prompt = tokenizer.apply_chat_template([...initial, message, tool], options);
    assert(prompt.includes("roll_dice") && prompt.includes('"total":8'));
    const history = tokenizer.apply_chat_template([
      ...initial, message, tool, { role: "assistant", content: "The total is 8." },
      { role: "user", content: "Thanks!" },
    ], { ...options, tools: [] });
    assert(history.includes("The total is 8.") && history.includes("Thanks!"));
    const finalPrompt = tokenizer.apply_chat_template([...initial, message, tool], { ...options, tools: [] });
    assert(finalPrompt.includes('"total":8'));
  }
}
console.log("All chat templates accept each model’s parsed history and named tool results without call IDs.");
if (process.argv.includes("--write-example")) {
  await writeFile(new URL("../src/example.json", import.meta.url), JSON.stringify(examples, null, 2) + "\n");
}
