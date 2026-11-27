import type { Model } from "./models";
import type { ToolResult } from "./tools";

export interface ToolCall {
  type: string;
  function: { name: string; arguments: Record<string, unknown> };
}

export interface Assistant {
  role: "assistant";
  content?: string;
  reasoning_content?: string;
  tool_calls?: ToolCall[];
}

export const FIELDS = ["reasoning_content", "tool_calls", "content"] as const;
export type Field = (typeof FIELDS)[number];

export type RegionEvent =
  | { type: "region_open"; field: string }
  | { type: "region_chunk"; field: string; text: string; dirty: boolean }
  | { type: "region_close"; field: string; value: unknown };

export interface Cast {
  callIndex: number;
  key: string;
  from: string;
  to: "integer" | "number";
}

export type InferenceEvent = RegionEvent |
  { type: "progress"; model: Model; progress?: number; singleModel?: boolean } |
  { type: "raw"; text: string } |
  { type: "replace_raw"; raw: string; regions: RegionEvent[] };

export interface Span {
  field: Field;
  start: number;
  end: number;
}

export interface Step {
  raw: string;
  message: Assistant;
  spans: Span[];
  pendingTool?: string;
  results: ToolResult[];
  casts: Cast[];
  cutOff: boolean;
  done: boolean;
}

export interface Turn {
  id: number;
  prompt: string;
  model: Model;
  runs: Partial<Record<Model, Step[]>>;
  liveStep?: number;
  finished?: boolean;
  error?: string;
  example?: boolean;
}
