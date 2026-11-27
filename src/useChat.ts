import { useEffect, useRef, useState } from "react";
import type { Message } from "@huggingface/transformers";

import type { createInference } from "./inference";
import { MODELS, SYSTEM_PROMPT } from "./models";
import type { Model } from "./models";
import type { InferenceEvent, Step, Turn } from "./protocol";
import { reply } from "./reply";
import type { Tool } from "./tools";
import { applyRegion, emptyStep } from "./utils/steps";

interface ActiveTurn {
  id: number;
  prompt: string;
  tools: Tool[];
  thinking: boolean;
}

export function useChat() {
  const [model, setModel] = useState<Model>("lfm");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState<{ model: Model; progress?: number }>();
  const [singleModel, setSingleModel] = useState(false);
  const [error, setError] = useState("");
  const history = useRef<Message[]>([{ role: "system", content: SYSTEM_PROMPT }]);
  const inference = useRef<Promise<ReturnType<typeof createInference>> | null>(null);
  const controller = useRef<AbortController | null>(null);
  const active = useRef<ActiveTurn | null>(null);
  const confirmed = useRef<Model>("lfm");
  const nextTurn = useRef(0);

  useEffect(() => () => {
    controller.current?.abort();
    const runtime = inference.current;
    inference.current = null;
    void runtime?.then((instance) => instance.dispose()).catch(console.warn);
  }, []);

  function begin(notice = "") {
    controller.current?.abort();
    const signal = new AbortController();
    controller.current = signal;
    setError(notice);
    setLoading(undefined);
    setBusy(true);
    return signal;
  }

  function progress(event: InferenceEvent) {
    if (event.type !== "progress") return;
    if (event.singleModel) setSingleModel(true);
    setLoading({ model: event.model, progress: event.progress });
  }

  async function load(target: Model, signal: AbortSignal) {
    const creation = inference.current ??= import("./inference").then(({ createInference }) => createInference());
    setLoading({ model: target });
    const runtime = await creation.catch((reason) => {
      if (inference.current === creation) inference.current = null;
      throw reason;
    });
    await runtime.load(target, (event) => { if (!signal.aborted) progress(event); }, signal);
    signal.throwIfAborted();
    setLoading(undefined);
    return runtime;
  }

  function changeTurn(id: number, update: (turn: Turn) => Turn) {
    setTurns((previous) => previous.map((turn) => turn.id === id ? update(turn) : turn));
  }

  function finish(signal: AbortController) {
    if (controller.current !== signal) return;
    controller.current = null;
    active.current = null;
    setBusy(false);
    setLoading(undefined);
  }

  async function run(turn: ActiveTurn, target: Model, fallback?: Model, notice?: string) {
    const { id, prompt, tools, thinking } = turn;
    const request = begin(notice);
    const { signal } = request;
    active.current = turn;
    const fresh: Turn = { id, prompt, model: target, runs: {} };
    setTurns((previous) => previous.some((item) => item.id === id)
      ? previous.map((item) => item.id === id ? fresh : item)
      : [...previous, fresh]);

    const messages = [...history.current, { role: "user", content: prompt }];
    const steps: Step[] = [];
    let loaded = false;
    try {
      const runtime = await load(target, signal);
      loaded = true;
      confirmed.current = target;
      const publish = () => {
        const copy = steps.slice();
        changeTurn(id, (previous) => ({
          ...previous, liveStep: copy.length - 1, runs: { [target]: copy },
        }));
      };
      await reply(messages, tools, async (thread, available) => {
        const index = steps.length;
        steps.push(emptyStep());
        publish();
        const update = (fn: (step: Step) => Step) => {
          steps[index] = fn(steps[index]);
          publish();
        };
        const result = await runtime.generate({
          model: target, messages: thread, tools: available, thinking,
        }, (event) => {
          if (signal.aborted) return;
          progress(event);
          switch (event.type) {
            case "raw":
              update((step) => ({ ...step, raw: step.raw + event.text }));
              break;
            case "replace_raw":
              update(() => event.regions.reduce(applyRegion, { ...emptyStep(), raw: event.raw }));
              break;
            case "region_chunk":
            case "region_close":
              update((step) => applyRegion(step, event));
              break;
          }
        }, signal);
        signal.throwIfAborted();
        setLoading(undefined);
        update((step) => ({
          ...step, message: result.message, casts: result.casts, cutOff: result.cutOff, done: true,
          pendingTool: undefined,
        }));
        return result.message;
      }, (results) => {
        steps[steps.length - 1] = { ...steps.at(-1)!, results };
        publish();
      });
      signal.throwIfAborted();
      history.current = messages;
    } catch (reason) {
      if (signal.aborted) return;
      if (!loaded && fallback && fallback !== target) {
        setModel(fallback);
        // Start a fresh run of the same draft without including any partial assistant message.
        void run(turn, fallback, undefined, `Could not load ${MODELS[target].label}. Switched back to ${MODELS[fallback].label}.`);
        return;
      }
      const detail = reason instanceof Error ? reason.message : String(reason);
      changeTurn(id, (previous) => ({
        ...previous,
        error: `${MODELS[target].label}: ${detail}`,
        runs: { [target]: steps.filter((step) => step.done) },
      }));
    } finally {
      if (!signal.aborted) changeTurn(id, (previous) => ({ ...previous, finished: true, liveStep: undefined }));
      finish(request);
    }
  }

  function submit(prompt: string, tools: Tool[], thinking: boolean) {
    if (controller.current || !prompt.trim()) return false;
    void run({ id: ++nextTurn.current, prompt: prompt.trim(), tools, thinking }, model);
    return true;
  }

  async function switchModel(target: Model) {
    if (target === model) return;
    setModel(target);
    if (active.current) {
      void run(active.current, target, confirmed.current);
      return;
    }
    const request = begin();
    try {
      await load(target, request.signal);
      confirmed.current = target;
    } catch (reason) {
      if (request.signal.aborted) return;
      setModel(confirmed.current);
      const detail = reason instanceof Error ? reason.message : String(reason);
      setError(`Could not load ${MODELS[target].label}. ${detail}`);
    } finally {
      finish(request);
    }
  }

  return { model, turns, busy, loading, singleModel, error, submit, switchModel };
}
