import {
  env, InterruptableStoppingCriteria, pipeline, TextStreamer,
} from "@huggingface/transformers";
import type { Message, TextGenerationPipeline } from "@huggingface/transformers";

import { MAX_NEW_TOKENS, MODELS } from "./models";
import type { Model } from "./models";
import type { Assistant, Cast, InferenceEvent, RegionEvent } from "./protocol";
import type { Tool } from "./tools";

env.allowLocalModels = false;
// Keep ONNX Runtime's WASM support on this thread too.
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

const oom = /out.of.memory|memory allocation|failed to allocate|allocation failed|device (?:was )?lost|GPUDevice.*destroyed|buffer size.*exceeds/i;

type Report = (event: InferenceEvent) => void;

interface Generation {
  model: Model;
  messages: Message[];
  tools: Tool[];
  thinking: boolean;
}

export function createInference() {
  const pipelines = new Map<Model, TextGenerationPipeline>();
  let singleModel = false;
  let queue = Promise.resolve();

  // Wait for an interrupted generation to release the GPU before switching models.
  function enqueue<T>(operation: () => Promise<T>) {
    const result = queue.then(operation);
    queue = result.then(() => {}, () => {});
    return result;
  }

  async function dispose() {
    for (const [model, generator] of pipelines) {
      pipelines.delete(model);
      await generator.dispose();
    }
  }

  async function useSingleModel(model: Model, report: Report) {
    singleModel = true;
    report({ type: "progress", model, singleModel });
    await dispose();
  }

  async function load(model: Model, report: Report, signal: AbortSignal) {
    signal.throwIfAborted();
    const cached = pipelines.get(model);
    if (cached) return cached;

    const gpu = (navigator as Navigator & {
      gpu?: { requestAdapter(): Promise<{ features: ReadonlySet<string> } | null> };
    }).gpu;
    const adapter = await gpu?.requestAdapter();
    signal.throwIfAborted();
    if (!adapter) throw new Error("WebGPU is unavailable. Open this demo in a browser with WebGPU enabled.");
    if (!adapter.features.has("shader-f16")) throw new Error("This WebGPU adapter lacks the shader-f16 support these models need.");
    report({ type: "progress", model });
    const create = () => {
      signal.throwIfAborted();
      return pipeline("text-generation", MODELS[model].id, {
        dtype: "q4f16",
        device: "webgpu",
        progress_callback: (event) => {
          if (!signal.aborted && event.status === "progress_total") report({ type: "progress", model, progress: event.progress });
        },
      });
    };
    if (singleModel) await dispose();
    let generator: TextGenerationPipeline;
    try {
      generator = await create();
    } catch (error) {
      if (signal.aborted || !pipelines.size || !oom.test(String(error))) throw error;
      await useSingleModel(model, report);
      generator = await create();
    }
    pipelines.set(model, generator);
    signal.throwIfAborted();
    return generator;
  }

  return {
    load: (model: Model, report: Report, signal: AbortSignal) => enqueue(() => load(model, report, signal)),
    generate: (input: Generation, report: Report, signal: AbortSignal) => enqueue(async () => {
      const { model } = input;
      let generator = await load(model, report, signal);
      try {
        return await generate(input, generator, report, signal);
      } catch (error) {
        if (signal.aborted || pipelines.size < 2 || !oom.test(String(error))) throw error;
        await useSingleModel(model, report);
        generator = await load(model, report, signal);
        report({ type: "replace_raw", raw: "", regions: [] });
        return generate(input, generator, report, signal);
      }
    }),
    dispose: () => enqueue(dispose),
  };
}

async function generate(
  { messages, tools, thinking }: Generation, generator: TextGenerationPipeline, report: Report, signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { tokenizer } = generator;
  const options = { tools, enable_thinking: thinking };

  // Inspector instrumentation. The pipeline still produces the authoritative chat message.
  const decode = { skip_special_tokens: false, clean_up_tokenization_spaces: false };
  const prompt = tokenizer.apply_chat_template(messages, { ...options, tokenize: false, add_generation_prompt: true });
  const prefix = tokenizer.decode(tokenizer.encode(prompt, { add_special_tokens: false }), decode);
  const parser = tokenizer.get_response_parser({ prefix, tools });
  let streamError: unknown;
  const emit = (events: RegionEvent[]) => {
    for (const event of events) report(event);
  };
  emit(parser.initial_events);
  let raw = "";
  const tokens: bigint[] = [];
  const streamer = new TextStreamer(tokenizer, {
    ...decode,
    skip_prompt: true,
    token_callback_function: (ids) => tokens.push(...ids),
    callback_function(text) {
      if (signal.aborted) return;
      raw += text;
      report({ type: "raw", text });
      if (!streamError) {
        try {
          emit(parser.feed(text));
        } catch (error) {
          streamError = error;
        }
      }
    },
  });

  const stopping = new InterruptableStoppingCriteria();
  const interrupt = () => stopping.interrupt();
  signal.addEventListener("abort", interrupt, { once: true });
  const [{ generated_text }] = await generator(messages, {
    tools,
    max_new_tokens: MAX_NEW_TOKENS,
    tokenizer_encode_kwargs: { enable_thinking: thinking },
    stopping_criteria: stopping,
    streamer,
  }).finally(() => signal.removeEventListener("abort", interrupt));
  signal.throwIfAborted();
  const message = generated_text.at(-1) as Assistant;
  const exact = tokenizer.decode(tokens, decode);
  let streamed: Assistant | undefined;
  try {
    if (exact !== raw) {
      // A streaming decode can split a token sequence at a different boundary.
      const replay = tokenizer.get_response_parser({ prefix, tools });
      const regions: RegionEvent[] = [...replay.initial_events, ...replay.feed(exact)];
      const [parsed, finalEvents] = replay.finalize();
      report({ type: "replace_raw", raw: exact, regions: [...regions, ...finalEvents] });
      streamed = parsed as Assistant;
    } else if (!streamError) {
      const [parsed, finalEvents] = parser.finalize();
      emit(finalEvents);
      streamed = parsed as Assistant;
    }
  } catch (error) {
    streamError = error;
    if (exact !== raw) report({ type: "replace_raw", raw: exact, regions: [] });
  }
  if (import.meta.env.DEV && streamed) {
    console.assert(JSON.stringify(sortKeys({ ...streamed, role: streamed.role ?? "assistant", content: streamed.content ?? "" })) ===
      JSON.stringify(sortKeys(message)), "Streaming and pipeline messages differ", { streamed, message });
  } else if (import.meta.env.DEV && streamError) {
    console.debug("Streaming parser could not finish the response.", streamError);
  }

  const casts: Cast[] = [];
  if (message.tool_calls?.length) {
    try {
      const untyped = tokenizer.parse_response(exact, { prefix }) as Assistant;
      message.tool_calls.forEach((call, callIndex) => {
        const before = untyped.tool_calls?.[callIndex]?.function.arguments;
        const schema = tools.find((tool) => tool.function.name === call.function.name)?.function.parameters.properties;
        for (const [key, value] of Object.entries(call.function.arguments)) {
          const from = before?.[key];
          const to = schema?.[key]?.type;
          if ((to === "integer" || to === "number") && typeof from === "string" && typeof value === "number") {
            casts.push({ callIndex, key, from, to });
          }
        }
      });
    } catch {
      // The inspector can omit cast annotations if the untyped response fails to parse.
    }
  }
  const eos = [generator.model._prepare_generation_config(null, {}).eos_token_id].flat();
  const cutOff = tokens.length >= MAX_NEW_TOKENS && !eos.includes(Number(tokens.at(-1)));
  return { message, cutOff, casts };
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => [key, sortKeys(child)]));
  }
  return value;
}
