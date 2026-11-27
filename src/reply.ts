import type { Message } from "@huggingface/transformers";

import type { Assistant, ToolCall } from "./protocol";
import { runTool } from "./tools";
import type { Tool, ToolResult } from "./tools";

export async function reply(
  messages: Message[],
  tools: Tool[],
  generate: (messages: Message[], tools: Tool[]) => Promise<Assistant>,
  showResults: (results: ToolResult[]) => void,
) {
  let toolCalls: ToolCall[] | null = null;
  let assistantMessage: Assistant;
  for (; toolCalls === null || toolCalls.length > 0;) {
    assistantMessage = await generate(messages, tools);
    messages.push(assistantMessage);
    toolCalls = assistantMessage.tool_calls ?? [];

    const results: ToolResult[] = [];
    for (const call of toolCalls) {
      const { name, arguments: args } = call.function;
      const result = runTool(name, args, tools);
      messages.push({ role: "tool", name, content: JSON.stringify(result) });
      results.push(result);
    }
    if (results.length) showResults(results);
  }
  return assistantMessage!;
}
