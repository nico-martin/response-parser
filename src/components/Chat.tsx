import {
  ArrowRight, ArrowUp, Brain, Calculator, ChevronDown, CircleAlert, Clock3,
  Dice5, MessageCircle, SlidersHorizontal, Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import Markdown from "react-markdown";

import { MODELS, MODEL_ORDER, PROMPTS } from "../models";
import type { Model } from "../models";
import type { Turn } from "../protocol";
import { Button } from "../theme";
import { TOOLS } from "../tools";
import type { Tool } from "../tools";

const TOOL_LABELS = ["Calculator", "Dice", "Time"];
const TOOL_ICONS = [Calculator, Dice5, Clock3];

interface ChatProps {
  className?: string;
  model: Model;
  turns: Turn[];
  busy: boolean;
  loading?: { model: Model; progress?: number };
  singleModel: boolean;
  error: string;
  onInspect: (id: number) => void;
  onModel: (model: Model) => void;
  onSubmit: (text: string, tools: Tool[], thinking: boolean) => boolean;
}

export default function Chat({
  className, model, turns, busy, loading, singleModel, error, onInspect, onModel, onSubmit,
}: ChatProps) {
  const [thinking, setThinking] = useState(true);
  const [enabled, setEnabled] = useState(TOOLS.map(() => true));
  const [text, setText] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLDetailsElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    if (turns.length && follow.current && timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [turns]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (settings.current?.open && !settings.current.contains(event.target as Node)) settings.current.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (onSubmit(text, TOOLS.filter((_, index) => enabled[index]), thinking)) {
      setText("");
      follow.current = true;
    }
  }

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = turns[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) document.getElementById(`turn-${next.id}`)?.focus();
  }

  return <div className={className}>
    <header className="masthead">
      <div className="masthead-inner">
        <a className="brand" href="./">
          <span className="brand-mark"><MessageCircle size={19} strokeWidth={2.5} /></span>
          <span className="brand-text">
            <span className="brand-title">Response Template</span>
            <span className="brand-version">with Transformers.js v4.4</span>
          </span>
        </a>
        <div className="masthead-actions">
          <label className="sr-only" htmlFor="model">Model</label>
          <div className="model-select">
            <span className="model-dot" data-model={model} />
            <select id="model" value={model} onChange={(event) => onModel(event.currentTarget.value as Model)}>
              {MODEL_ORDER.map((key) => <option key={key} value={key}>{MODELS[key].label}</option>)}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </div>
          <details ref={settings} className="settings" onKeyDown={(event) => {
            if (event.key !== "Escape" || !settings.current?.open) return;
            event.stopPropagation();
            settings.current.open = false;
            settings.current.querySelector("summary")?.focus();
          }}>
            <summary aria-label="Chat settings" title="Chat settings"><SlidersHorizontal size={17} /></summary>
            <div className="settings-panel">
              <h2>Chat settings</h2>
              <button className="toggle" type="button" role="switch" aria-checked={thinking} onClick={() => setThinking(!thinking)}>
                <Brain size={16} /> Thinking <i />
              </button>
              <p>Tools</p>
              {TOOLS.map((tool, index) => {
                const Icon = TOOL_ICONS[index];
                return <button key={tool.function.name} className="toggle" type="button" role="switch" aria-checked={enabled[index]}
                  onClick={() => setEnabled((previous) => previous.map((on, i) => i === index ? !on : on))}>
                  <Icon size={16} /> {TOOL_LABELS[index]} <i />
                </button>;
              })}
            </div>
          </details>
        </div>
      </div>
    </header>

    <main className="chat" aria-label="Chat">
      <div className="chat-status">
        {loading && <div className="download" role="status">
          <span>Loading {MODELS[loading.model].label}{loading.progress === undefined ? "…" : ` · ${Math.round(loading.progress)}%`}</span>
          <progress max={100} value={loading.progress} aria-label={`${MODELS[loading.model].label} load progress`} />
        </div>}
        {singleModel && <p className="memory-note">Running one model at a time to save memory.</p>}
        {error && <p className="error-note" role="alert"><CircleAlert size={16} />{error}</p>}
      </div>
      <div className="timeline" ref={timeline} onScroll={(event) => {
        const element = event.currentTarget;
        follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 42;
      }}>
        <div className="thread">
          {turns.length === 0 ? <section className="welcome" aria-labelledby="welcome-title">
            <div className="welcome-copy">
              <span className="eyebrow"><Sparkles size={14} /> Local chat</span>
              <h1 id="welcome-title">Let’s chat<span>.</span></h1>
              <p>Ask a question, roll some dice, or just say hello.</p>
              <div className="suggestions" aria-label="Suggested prompts">
                {PROMPTS.map(({ label, text: prompt }, index) => {
                  const Icon = TOOL_ICONS[index];
                  return <button type="button" title={prompt} key={label} onClick={() => {
                    setText(prompt);
                    composer.current?.focus();
                  }}><Icon size={15} />{label}</button>;
                })}
              </div>
            </div>
            <svg className="welcome-art" viewBox="0 0 206 158" fill="none" aria-hidden="true">
              <path className="art-mint" d="M24 24h121a16 16 0 0 1 16 16v47a16 16 0 0 1-16 16H73l-31 18 5-18H24A16 16 0 0 1 8 87V40a16 16 0 0 1 16-16Z" />
              <path className="art-outline" d="M31 16h114a16 16 0 0 1 16 16v47a16 16 0 0 1-16 16H72l-26 18 4-18H31a16 16 0 0 1-16-16V32a16 16 0 0 1 16-16Z" />
              <circle cx="58" cy="55" r="4" /><circle cx="87" cy="55" r="4" /><circle cx="116" cy="55" r="4" />
              <path className="art-yellow" d="M115 81h70a14 14 0 0 1 14 14v29a14 14 0 0 1-14 14h-8l3 14-24-14h-41a14 14 0 0 1-14-14V95a14 14 0 0 1 14-14Z" />
              <path className="art-outline" d="M113 76h67a14 14 0 0 1 14 14v28a14 14 0 0 1-14 14h-9l4 14-23-14h-39a14 14 0 0 1-14-14V90a14 14 0 0 1 14-14Z" />
              <path className="art-lines" d="M123 98h47m-47 12h33m16-97v14m-7-7h14m14 18v8m-4-4h8" />
            </svg>
          </section> : turns.map((turn, index) => {
            const steps = turn.runs[turn.model] ?? [];
            const answers = steps.filter((step) => step.message.content?.trim());
            const isLive = busy && index === turns.length - 1 && !turn.finished && !turn.error;
            const showWaiting = isLive && !answers.length;
            return <article className="turn" key={turn.id}>
              <p className="user-bubble">{turn.prompt}</p>
              <div className="assistant">
                <span className="avatar" data-model={turn.model}><MessageCircle size={17} /></span>
                <div className="assistant-body">
                  <span className="model-badge">{MODELS[turn.model].label}</span>
                  <div className="answer" aria-live={isLive ? "polite" : undefined}>
                    {answers.map((step, answerIndex) => <Markdown key={answerIndex}>{step.message.content}</Markdown>)}
                  </div>
                  {showWaiting && <p className="waiting" role="status"><span /><span /><span />
                    <span className="sr-only">{loading ? "Preparing model" : "Preparing reply"}</span>
                  </p>}
                  {steps.some((step) => step.cutOff) && <p className="cut-off"><CircleAlert size={14} /> Reply cut off at the token limit</p>}
                  {turn.error && <p className="error-note" role="alert"><CircleAlert size={16} />{turn.error}</p>}
                  {!isLive && turn.finished && !turn.error && !answers.length && <p className="reply-status">No text reply.</p>}
                  {steps.length > 0 && <button id={`turn-${turn.id}`} className="text-button inspect-reply" type="button"
                    aria-haspopup="dialog" onClick={() => onInspect(turn.id)} onKeyDown={(event) => move(event, index)}>
                    How it answered <ArrowRight size={14} />
                  </button>}
                </div>
              </div>
            </article>;
          })}
        </div>
      </div>
      <div className="chat-bottom">
        <form className="compose" onSubmit={submit}>
          <label className="sr-only" htmlFor="prompt">Message</label>
          <textarea ref={composer} id="prompt" rows={2} placeholder="Write a message…" value={text}
            onChange={(event) => setText(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            }} />
          <div className="compose-actions">
            <Button variant="primary" type="submit" disabled={busy || !text.trim()}>Send <ArrowUp size={17} /></Button>
          </div>
        </form>
        <footer className="footer">
          <span className="local-note"><span className="local-dot" /> Runs on your device</span>
          <button className="text-button" type="button" aria-haspopup="dialog" onClick={() => onInspect(0)}>
            Explore response templates <ArrowRight size={13} />
          </button>
        </footer>
      </div>
    </main>
  </div>;
}
