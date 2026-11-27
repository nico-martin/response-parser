---
title: Response Template with Transformers.js v4.4
emoji: 🧩
colorFrom: purple
colorTo: indigo
sdk: static
app_build_command: pnpm build
app_file: dist/index.html
short_description: Different model syntax, same message shape.
models:
  - onnx-community/LFM3-1.7B-ONNX
  - onnx-community/gemma-4-E2B-it-ONNX
  - onnx-community/Qwen3-0.6B-ONNX
---

# Response Template with Transformers.js v4.4

Compare what LFM3, Gemma 4, and Qwen3 write with the messages Transformers.js parses. LFM3 uses XML-style tool calls, Gemma 4 uses its own markers and JSON-like arguments, and Qwen3 wraps JSON tool calls in tags. When their message keys and types match, the inspector shows **Same shape**.

## Run locally

With Node.js 22 and pnpm:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Vite prints. **Explore response templates** opens an explanation and a comparison from tokenizer-parsed fixtures without downloading a model. For live generation, use a browser with WebGPU and `shader-f16`. Pick a model, then **Send** a message. Open **How it answered** to inspect the steps and tool results. The models download on first use. Transformers.js runs on the main thread using WebGPU, and tools run locally. Each tool result is appended to the conversation before the next generation.

The calculator takes `a`, `b`, and one `operator` per call. The built-in example shows three steps: multiply `17 × 23`, use the returned `391` to add `4`, then answer `395`. Live models may group calls into one reply or finish a calculation themselves.

`pnpm build` produces `dist/`. For another static host, serve that folder over HTTPS.

## Deploy to Hugging Face

Run `pnpm run deploy` to build and publish `dist/` to the [response-parser Space](https://huggingface.co/spaces/nico-martin/response-parser). The script stages the static build in a temporary clone and pushes it to `main`. It requires Git Xet, Git LFS, and SSH write access to the Space.

Run `pnpm run deploy --dry-run` to build and preview the staged changes without committing or pushing.

## Verification

```sh
pnpm test
pnpm verify
pnpm dev --host 127.0.0.1 --port 4175 --strictPort
```

With that dev server running, use a second terminal for the live WebGPU check:

```sh
pnpm verify:browser --all-prompts
```

The live check uses the system Chrome via Playwright. Use `APP_URL` to target a different Vite URL, or add `--headed` if your GPU requires a visible browser. `pnpm verify --write-example` regenerates the preview data from the fixture tokens and current Hub tokenizer configs.

### Findings for Transformers.js `4.4.0-next.1`

| Question | Result |
| --- | --- |
| Does the text generation pipeline load Gemma 4? | Yes. All three repositories generated in Chrome with WebGPU at `q4f16` using `pipeline("text-generation", modelId, options)`. Gemma 4 uses its text-only route, loading the embedding and decoder sessions without the vision or audio encoders. |
| What does a parsed tool call look like? | All three return `{ type: "function", function: { name, arguments } }` with an arguments object. A tool schema casts LFM3's XML text into numeric arguments. Gemma 4 and Qwen3 emit numeric literals. |
| How are tool results represented? | Use `{ role: "tool", name, content: JSON.stringify(result) }`, with no call ID. |
| Do parsed messages transfer between models? | All three chat templates accepted all three parsed histories, including `reasoning_content`, `tool_calls`, and tool results. Each template decides which earlier reasoning to include in its prompt. |
| Do streaming and the pipeline agree? | The fixture script checked actual pipeline prompt token IDs and compared its final message with the streamed parser result. The worker decodes the prompt IDs using the pipeline's decode options and normalizes pipeline defaults for the development assertion. The UI uses the pipeline result at the end of each step. |
| Where does the response template come from? | `tokenizer.response_template` matched the `response_template` in each repository's `tokenizer_config.json`. Each model panel links to that file on Hugging Face. |
| How reliable are tool calls? | All three models called the intended tools in the live checks. LFM3 and Gemma 4 used the first calculator result in a separate call and answered `395`. Qwen3 also answered correctly in tested runs, but either grouped both calculator calls into one assistant message or did the final addition itself. |

Turning thinking off changed both rendered prompts and produced no `reasoning_content` in the live checks. A model can still emit stray syntax or produce a malformed call. The inspector preserves its raw text; the pipeline's content fallback remains usable as a chat message.
