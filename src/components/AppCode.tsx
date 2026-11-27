import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import { Check, FileCode2 } from "lucide-react";
import { useMemo } from "react";

import { MAX_NEW_TOKENS } from "../models";

hljs.registerLanguage("typescript", typescript);

export default function AppCode({ modelId }: { modelId: string }) {
  const highlighted = useMemo(() => hljs.highlight(`import { pipeline } from "@huggingface/transformers";
import { TOOLS as tools, runTool } from "./tools";

const MODEL_ID = ${JSON.stringify(modelId)};
const generator = await pipeline("text-generation", MODEL_ID, {
  dtype: "q4f16", device: "webgpu",
});

const messages = [
  { role: "user", content: "Use the calculator: what is 17 × 23 + 4?" },
];

let toolCalls = null;
for (; toolCalls === null || toolCalls.length > 0;) {
  // Generate from the conversation so far.
  const [output] = await generator(messages, {
    tools, max_new_tokens: ${MAX_NEW_TOKENS},
  });
  const assistantMessage = output.generated_text.at(-1);
  messages.push(assistantMessage);
  toolCalls = assistantMessage.tool_calls ?? [];

  // Add tool results to the same array for the next generation.
  for (const call of toolCalls) {
    const { name, arguments: args } = call.function;
    const result = runTool(name, args);
    messages.push({ role: "tool", name, content: JSON.stringify(result) });
  }
}

console.log(messages.at(-1).content);`, { language: "typescript" }).value, [modelId]);

  return <section className="app-code" aria-labelledby="app-code-title">
    <h3 id="app-code-title"><FileCode2 size={16} /> App code</h3>
    <pre><code className="hljs language-typescript" dangerouslySetInnerHTML={{ __html: highlighted }} /></pre>
    <p className="zero-lines"><Check size={15} /> Model-specific parsing code: <strong>0 lines</strong></p>
  </section>;
}
