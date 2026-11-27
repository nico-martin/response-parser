import { ArrowUpRight, Braces, Check, ChevronLeft, ChevronRight, Wrench, X } from "lucide-react";
import { useState } from "react";

import { MODELS, MODEL_ORDER } from "../models";
import type { Model } from "../models";
import { FIELDS } from "../protocol";
import type { Step, ToolCall, Turn } from "../protocol";
import { Button } from "../theme";
import cn from "../utils/classnames";
import AppCode from "./AppCode";
import CodeComparison, { shape } from "./CodeComparison";
import { FIELD_INFO } from "./fields";
import ResponseTemplateAbout from "./ResponseTemplateAbout";

function calculatorExpression(call: ToolCall["function"]) {
  if (call.name !== "calculator") return null;
  const { a, b, operator } = call.arguments ?? {};
  if (typeof a !== "number" || typeof b !== "number" || typeof operator !== "string") return null;
  const symbol = operator === "*" ? "×" : operator === "/" ? "÷" : operator;
  return `${a} ${symbol} ${b}`;
}

interface InspectorProps {
  className?: string;
  turn: Turn;
  model: Model;
  close: () => void;
}

function comparison(steps: { name: string; step?: Step }[]) {
  const shapes = steps.flatMap(({ name, step }) => step?.done ? [{ name, fields: shape(step.message) }] : []);
  const missing = steps.filter(({ step }) => !step?.done).map(({ name }) => name);
  if (missing.length) {
    return { text: `No complete message: ${missing.join(", ")}`, same: false };
  }
  const keys = new Set(shapes.flatMap(({ fields }) => Object.keys(fields)));
  const diffs = [...keys].flatMap((key) => {
    const types = shapes.map(({ name, fields }) => `${name}: ${fields[key] ?? "absent"}`);
    return new Set(shapes.map(({ fields }) => fields[key])).size > 1 ? [`${key} (${types.join(", ")})`] : [];
  });
  return diffs.length ? { text: diffs.join(" · "), same: false } : { text: "Same shape", same: true };
}

function ToolResults({ step }: { step?: Step }) {
  if (!step?.message.tool_calls?.length) return null;
  return <div className="step-activity">
    {step.message.tool_calls.map(({ function: call }, index) => {
      const result = step.results[index];
      const failed = result && "error" in result;
      const expression = calculatorExpression(call);
      return <div className={cn("tool-result field-tool_calls", failed && "tool-error")} key={index}>
        <Wrench size={14} />
        <code>{expression ?? call.name}</code>
        {result && <span className="result-value">{failed ? "Error" : expression ? "=" : "returned"} <code>
          {failed ? result.error : JSON.stringify("result" in result ? result.result : result)}
        </code></span>}
      </div>;
    })}
  </div>;
}

export default function Inspector({ className, turn, model, close }: InspectorProps) {
  const [stepChoice, setStepChoice] = useState<number>();
  const models = turn.example ? MODEL_ORDER : [turn.model];
  const count = Math.max(...models.map((key) => turn.runs[key]?.length ?? 0), 1);
  const defaultStep = turn.liveStep ?? 0;
  const index = Math.min(stepChoice ?? defaultStep, count - 1);
  const picked = (key: Model) => turn.runs[key]?.[index];
  const match = turn.example
    ? comparison(models.map((key) => ({ name: MODELS[key].label, step: picked(key) })))
    : undefined;
  const id = MODELS[model].id;

  return <section className={cn("card inspector", turn.example && "comparison", className)} aria-label="Under the hood">
    <header className="section-head">
      <div className="inspector-heading">
        {turn.example && <span className="eyebrow">Example conversation</span>}
        <h2 id="inspector-title">{turn.example ? "Explore response templates" : "How it answered"}</h2>
        {!turn.example && <p>{turn.prompt}</p>}
      </div>
      <Button variant="icon" className="close-inspector" onClick={close} aria-label="Close reply details"><X size={21} /></Button>
    </header>
    <div className="inspector-body">
      {turn.example && <ResponseTemplateAbout />}
      {turn.example && <p className="example-prompt">Example: <strong>What is 17 × 23 + 4?</strong></p>}
      <div className="inspect-toolbar">
        <div className="legend" aria-label="Field colors">
          {FIELDS.map((field) => {
            const { Icon, label } = FIELD_INFO[field];
            return <span key={field} className={`field-${field}`}><Icon size={13} /> {label}</span>;
          })}
        </div>
        {match && <div className={cn("shape-match", match.same && "same")}>
          {match.same ? <Check size={15} /> : <Braces size={15} />}{match.text}
        </div>}
        {count > 1 && <div className="step-control" aria-label="Generation step">
          <Button variant="icon" disabled={index === 0} onClick={() => setStepChoice(index - 1 === defaultStep ? undefined : index - 1)} aria-label="Previous step"><ChevronLeft size={15} /></Button>
          <span>Step <b>{index + 1} of {count}</b></span>
          <Button variant="icon" disabled={index + 1 >= count} onClick={() => setStepChoice(index + 1 === defaultStep ? undefined : index + 1)}
            aria-label="Next step"><ChevronRight size={15} /></Button>
        </div>}
      </div>
      <div className="model-panels">
        {models.map((key) => {
          const { label, id, templateLine } = MODELS[key];
          return <section className="model-panel" aria-label={label} key={key}>
            <header className="model-panel-header">
              <div className="model-panel-title">
                <h3>{label}</h3>
                <a href={`https://huggingface.co/${id}/blob/main/tokenizer_config.json#L${templateLine}`}
                  aria-label={`${label} response template on Hugging Face`} target="_blank" rel="noreferrer">
                  Response template <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              </div>
              <ToolResults step={picked(key)} />
            </header>
            <div className="code-grid"><CodeComparison model={key} step={picked(key)} /></div>
          </section>;
        })}
      </div>
      <AppCode modelId={id} />
    </div>
  </section>;
}
