import { useEffect, useRef, useState } from "react";

import Chat from "./components/Chat";
import Inspector from "./components/Inspector";
import example from "./example.json";
import { PROMPTS } from "./models";
import type { Model } from "./models";
import type { Step, Turn } from "./protocol";
import { useChat } from "./useChat";

const EXAMPLE = example as Record<Model, Step[]>;

export default function App() {
  const chat = useChat();
  const [inspected, setInspected] = useState<number>();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const popup = dialog.current;
    if (!popup || inspected === undefined) return;
    if (!popup.open) popup.showModal();
    popup.scrollTop = 0;
    popup.querySelector<HTMLButtonElement>(".close-inspector")?.focus();
  }, [inspected]);

  const exampleTurn: Turn = {
    id: 0,
    model: chat.model,
    prompt: PROMPTS[0].text,
    example: true,
    runs: EXAMPLE,
  };
  const selected = inspected === 0 ? exampleTurn : chat.turns.find((turn) => turn.id === inspected);

  return <>
    <Chat className="chat-app" model={chat.model} turns={chat.turns}
      busy={chat.busy} loading={chat.loading} singleModel={chat.singleModel} error={chat.error}
      onInspect={setInspected}
      onModel={(model) => void chat.switchModel(model)} onSubmit={chat.submit} />
    <dialog className="inspector-dialog" aria-labelledby="inspector-title" ref={dialog}
      onClose={() => setInspected(undefined)} onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
      {selected && <Inspector key={`${selected.id}-${selected.model}`} turn={selected} model={chat.model}
        close={() => dialog.current?.close()} />}
    </dialog>
  </>;
}
