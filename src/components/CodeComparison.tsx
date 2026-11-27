import { Fragment, useState } from "react";
import type { ReactNode } from "react";

import { MODELS } from "../models";
import type { Model } from "../models";
import { FIELDS } from "../protocol";
import type { Assistant, Cast, Field, Step } from "../protocol";
import cn from "../utils/classnames";
import { FIELD_INFO } from "./fields";

interface CodeComparisonProps {
  className?: string;
  model: Model;
  step?: Step;
}

function Text({ text, syntax }: { text: string; syntax?: "tags" | "gap" }) {
  if (!syntax) return text;
  const delimiters = syntax === "tags" ? /(<[^>\n]*>)/g : /(<[^>\n]*>[^\s<{]*|[^\s<>]+)/g;
  return text.split(delimiters).map((part, index) =>
    index % 2 ? <span className="delimiter" key={index}>{part}</span> : part);
}

function LinkedField({ field, highlight, setHighlight, children }: {
  field: Field;
  highlight?: Field;
  setHighlight: (value?: Field) => void;
  children: ReactNode;
}) {
  return <span className={cn("field-link", `field-${field}`, highlight === field && "highlight")}
    onMouseEnter={() => setHighlight(field)} onMouseLeave={() => setHighlight(undefined)}
    onFocus={() => setHighlight(field)} onBlur={() => setHighlight(undefined)}
    tabIndex={0} aria-label={FIELD_INFO[field].label}>{children}</span>;
}

function RawText({ step, highlight, setHighlight }: {
  step: Step; highlight?: Field; setHighlight: (value?: Field) => void;
}) {
  let end = 0;
  return <>
    {step.spans.map(({ start, end: next, field }) => {
      const gap = step.raw.slice(end, start);
      end = next;
      return <Fragment key={start}>
        <Text text={gap} syntax="gap" />
        <LinkedField field={field} highlight={highlight} setHighlight={setHighlight}>
          <Text text={step.raw.slice(start, next)} syntax={field === "tool_calls" ? "tags" : undefined} />
        </LinkedField>
      </Fragment>;
    })}
    <Text text={step.raw.slice(end)} syntax="gap" />
  </>;
}

const KEY_ORDER = ["role", ...FIELDS, "type", "function", "name", "arguments"];

function jsonEntries(value: object) {
  const order = (key: string) => KEY_ORDER.includes(key) ? KEY_ORDER.indexOf(key) : KEY_ORDER.length;
  return Object.entries(value).sort(([left], [right]) => order(left) - order(right));
}

function ToolJson({ value, casts, path = [], indent = 2 }: {
  value: unknown; casts: Cast[]; path?: (number | string)[]; indent?: number;
}): ReactNode {
  if (!value || typeof value !== "object") return JSON.stringify(value);
  const array = Array.isArray(value);
  const entries = array ? value.map((child, index) => [index, child] as const) : jsonEntries(value);
  const argumentsObject = path.length === 3 && path[1] === "function" && path[2] === "arguments";
  const inline = argumentsObject && JSON.stringify(value).length <= 65 && entries.every(([, child]) => child === null || typeof child !== "object");
  const multiline = entries.length > 0 && !inline;
  return <>{array ? "[" : "{"}{multiline && "\n"}
    {entries.map(([key, child], index) => {
      const cast = argumentsObject && casts.find((entry) => entry.callIndex === path[0] && entry.key === key);
      const hasNext = index < entries.length - 1;
      return <Fragment key={key}>{multiline && " ".repeat(indent + 2)}{!array && `${JSON.stringify(key)}: `}
        {cast ? <span className="cast-value">{JSON.stringify(child)}</span>
          : <ToolJson value={child} casts={casts} path={[...path, key]} indent={indent + 2} />}
        {hasNext && ","}
        {cast && <span className="cast-note" title={`Raw text: ${JSON.stringify(cast.from)}`}>cast to {cast.to}</span>}
        {multiline ? "\n" : hasNext && " "}
      </Fragment>;
    })}{multiline && " ".repeat(indent)}{array ? "]" : "}"}</>;
}

function ParsedJson({ step, highlight, setHighlight }: {
  step: Step; highlight?: Field; setHighlight: (value?: Field) => void;
}) {
  const entries = jsonEntries(step.message);
  return <>{"{\n"}{entries.map(([key, value], index) => {
    const field = FIELDS.find((name) => name === key);
    const showValue = key === "tool_calls" && Array.isArray(value)
      ? <ToolJson value={value} casts={step.casts} />
      : JSON.stringify(value, null, 2)?.replaceAll("\n", "\n  ");
    return <Fragment key={key}>{"  "}{field
      ? <LinkedField field={field} highlight={highlight} setHighlight={setHighlight}>
        <strong>{JSON.stringify(key)}</strong>{": "}{showValue}
      </LinkedField>
      : <>{JSON.stringify(key)}{": "}{showValue}</>}{index < entries.length - 1 ? ",\n" : "\n"}</Fragment>;
  })}{"}"}</>;
}

export function shape(message: Assistant) {
  return Object.fromEntries(Object.entries(message).map(([key, value]) => [
    key, Array.isArray(value) ? "array" : typeof value,
  ]));
}

export default function CodeComparison({ className, model, step }: CodeComparisonProps) {
  const [highlight, setHighlight] = useState<Field>();
  const name = MODELS[model].label;
  const raw = <section className={cn("code-column raw-column", className)} aria-label={`${name} raw output`}>
    <header><h4>Raw output</h4></header>
    <div className="code-content">
      {step?.raw ? <pre><RawText {...{ step, highlight, setHighlight }} /></pre>
        : <p className="code-empty">{step ? "Waiting for tokens…" : "No output for this step."}</p>}
    </div>
  </section>;
  const parsed = <section className="code-column parsed-column" aria-label={`${name} parsed message`}>
    <header><h4>Parsed message</h4></header>
    <div className="code-content">
      {step ? <><pre><ParsedJson {...{ step, highlight, setHighlight }} /></pre>
        {step.pendingTool && <p className="pending field-tool_calls">
          <FIELD_INFO.tool_calls.Icon size={13} /> Parsing tool arguments…
        </p>}</> : <p className="code-empty">No message for this step.</p>}
    </div>
    {step && <div className="shape" aria-label="Message shape">
      <strong>Shape</strong>
      {Object.entries(shape(step.message)).map(([key, type]) =>
        <span key={key} className={cn("shape-item", key !== "role" && `field-${key}`)}>
          {key}: {type === "array" ? `array(${step.message.tool_calls?.length})` : type}
        </span>)}
      {step.done && step.message.reasoning_content === undefined && <span className="shape-item">
        reasoning_content: absent
      </span>}
    </div>}
  </section>;
  return <>{raw}{parsed}</>;
}
