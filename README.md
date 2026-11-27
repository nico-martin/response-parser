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

[Try the demo on Hugging Face](https://huggingface.co/spaces/nico-martin/response-parser). Compare raw responses from LFM3, Gemma 4, and Qwen3 with the messages Transformers.js parses. **Explore response templates** shows the comparison without model downloads. In chat, **How it answered** shows tool calls, results, and raw vs. parsed output.

## Run locally

Requires Node.js 22 and pnpm. Live chat needs WebGPU with `shader-f16`; inference runs on the browser’s main thread.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

## Verify and deploy

- `pnpm test` checks the tools. `pnpm verify` checks response parsing, streaming, and cross-model chat history. Add `--write-example` to regenerate the built-in comparison.
- `APP_URL=http://localhost:5173 pnpm verify:browser --all-prompts` checks live WebGPU inference in Chrome. Use the URL printed by `pnpm dev`.
- `pnpm build` creates `dist/`. `pnpm run deploy` publishes it to the Space with Git Xet, Git LFS, and SSH access. Add `--dry-run` to preview changes without pushing.

All three models use the same text-generation pipeline at `q4f16` and return the same tool call structure despite different raw formats. LFM3’s XML arguments are cast using the tool schema. In live checks, LFM3 and Gemma 4 completed the calculator example in two calls; Qwen3 sometimes combined the calls or did the last addition itself.
