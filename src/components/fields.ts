import { Brain, Wrench, MessageSquareText } from "lucide-react";

export const FIELD_INFO = {
  reasoning_content: { label: "Thinking", Icon: Brain, color: "purple" },
  tool_calls: { label: "Tool calls", Icon: Wrench, color: "orange" },
  content: { label: "Answer", Icon: MessageSquareText, color: "green" },
};
