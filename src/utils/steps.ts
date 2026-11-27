import { FIELDS } from "../protocol";
import type { Field, RegionEvent, Step } from "../protocol";

export function emptyStep(): Step {
  return { raw: "", message: { role: "assistant" }, spans: [], results: [], casts: [], cutOff: false, done: false };
}

export function applyRegion(step: Step, event: RegionEvent): Step {
  if (event.type === "region_open" || !FIELDS.includes(event.field as Field)) return step;
  const field = event.field as Field;
  if (event.type === "region_close") {
    const message = { ...step.message };
    if (field === "tool_calls") {
      const calls = Array.isArray(event.value) ? event.value : [event.value];
      const valid = calls.filter((call) => typeof call?.function?.name === "string");
      if (valid.length) message.tool_calls = [...(message.tool_calls ?? []), ...valid];
    } else if (typeof event.value === "string" && (event.value || message[field] !== undefined)) {
      message[field] = event.value;
    }
    return { ...step, message, pendingTool: undefined };
  }
  const start = step.raw.indexOf(event.text, step.spans.at(-1)?.end ?? 0);
  let spans = step.spans;
  if (event.text && start !== -1) {
    const previous = spans.at(-1);
    const end = start + event.text.length;
    spans = previous?.field === field && previous.end === start
      ? [...spans.slice(0, -1), { ...previous, end }]
      : [...spans, { field, start, end }];
  }
  if (event.dirty || field === "tool_calls") {
    return { ...step, spans, pendingTool: (step.pendingTool ?? "") + event.text };
  }
  return { ...step, spans, message: { ...step.message, [field]: (step.message[field] ?? "") + event.text } };
}
