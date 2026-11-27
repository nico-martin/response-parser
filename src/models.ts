export const MODELS = {
  lfm: { label: "LFM3", id: "onnx-community/LFM3-1.7B-ONNX", templateLine: 11 },
  gemma: { label: "Gemma 4", id: "onnx-community/gemma-4-E2B-it-ONNX", templateLine: 34 },
  qwen: { label: "Qwen3", id: "onnx-community/Qwen3-0.6B-ONNX", templateLine: 240 },
} as const;

export type Model = keyof typeof MODELS;
export const MODEL_ORDER: Model[] = ["lfm", "gemma", "qwen"];
export const MAX_NEW_TOKENS = 1024;
export const SYSTEM_PROMPT =
  "You are a concise assistant. When an available tool matches a request, call it before answering. " +
  "Use calculator for arithmetic, roll_dice for dice (six sides unless specified), and get_current_time " +
  "for the current time in an IANA timezone. For multi-step arithmetic, follow the order of operations: " +
  "call calculator for the first operation, wait for its result, and use that result in the next call. " +
  "After the final tool result, answer the user directly.";

export const PROMPTS = [
  { label: "Do the math", text: "What is 17 × 23 + 4? First call the calculator only to multiply 17 by 23, then stop and wait for the tool result. In the next turn, use that numeric result to add 4." },
  { label: "Roll two dice", text: "Roll two six-sided dice and add them up." },
  { label: "Time in Tokyo", text: "What time is it in Tokyo right now?" },
];
