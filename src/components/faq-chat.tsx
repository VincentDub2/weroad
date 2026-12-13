"use client";

import { ArrowUp, ExternalLink, MessageCircle, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { maxQuestionLength, missingKeyMessage, type ChatEvent, type FaqSource } from "@/lib/faq/chat-events";
import { cn } from "@/lib/utils";

const suggestions = ["Are flights included?", "Can I change my booking?"];
const interruptedMessage = "The reply was interrupted. You can try asking again.";

type Turn = {
  question: string;
  answer: string;
  sources: FaqSource[];
  status?: string;
};

function answerText(text: string) {
  return text.replace(/\s*\[FAQ \d+\]/gi, "").replace(/\s*\[(?:F(?:A(?:Q(?: \d*)?)?)?)?$/i, "");
}

export function FaqChat({ className }: { className?: string }) {
  const [availability, setAvailability] = useState<boolean | "error" | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = transcript.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [turns, pending]);

  async function checkAvailability(open: boolean) {
    if (!open) return;
    try {
      const response = await fetch("/api/chat", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const { enabled } = await response.json();
      setAvailability(Boolean(enabled));
    } catch {
      setAvailability("error");
    }
  }

  async function send(question: string) {
    if (availability !== true || pending || !question.trim()) return;
    const turn: Turn = { question: question.trim(), answer: "", sources: [] };
    const position = turns.length;
    setTurns([...turns, { ...turn }]);
    setDraft("");
    setPending(true);

    const updateTurn = () => {
      const snapshot = { ...turn, sources: [...turn.sources] };
      setTurns((current) => current.map((entry, index) => index === position ? snapshot : entry));
    };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: turn.question }),
      });
      if (response.status === 503) {
        setAvailability(false);
        turn.status = "Chat is unavailable.";
        return;
      }
      if (!response.ok || !response.body) throw new Error();

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let finished = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const event: ChatEvent = JSON.parse(line);
          if (event.type === "text_delta") turn.answer += event.text;
          if (event.type === "source") turn.sources.push(event);
          if (event.type === "interrupted") turn.status = interruptedMessage;
          if (event.type === "done" || event.type === "interrupted") finished = true;
        }
        updateTurn();
      }
      if (!finished) turn.status = interruptedMessage;
    } catch {
      turn.status = interruptedMessage;
    } finally {
      updateTurn();
      setPending(false);
    }
  }

  return (
    <Dialog.Root onOpenChange={checkAvailability}>
      <Dialog.Trigger
        className={cn(
          "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#d62643] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#b81d36] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700",
          className,
        )}
      >
        <MessageCircle aria-hidden="true" size={17} />
        Ask a question
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-950/45 data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex h-[min(90dvh,39rem)] flex-col overflow-hidden rounded-t-[1.75rem] border border-slate-200 bg-white text-slate-950 shadow-2xl data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-3 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:h-[min(43rem,calc(100dvh-3rem))] sm:w-[27rem] sm:rounded-[1.75rem]">
          <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-5">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-700">
              <MessageCircle aria-hidden="true" size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-base font-bold tracking-tight">WeRoad trip assistant</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-slate-600">
                Ask about flights, bookings or traveling with WeRoad.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close chat"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-rose-700"
            >
              <X aria-hidden="true" size={19} />
            </Dialog.Close>
          </div>

          <div
            ref={transcript}
            aria-label="Conversation"
            role="log"
            aria-live={pending ? "off" : "polite"}
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5"
          >
            {availability === false && (
              <div role="status" className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                <p className="font-semibold text-slate-950">Chat is unavailable</p>
                <p>{missingKeyMessage}</p>
              </div>
            )}
            {availability === "error" && (
              <p role="status" className="text-sm text-slate-600">Chat is unavailable right now. Reopen this panel to try again.</p>
            )}
            {availability === null && <p role="status" className="text-sm text-slate-600">Checking chat availability…</p>}
            {availability === true && turns.length === 0 && (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((question) => (
                  <button
                    key={question}
                    type="button"
                    className="cursor-pointer rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800 focus-visible:outline-2 focus-visible:outline-rose-700"
                    onClick={() => void send(question)}
                  >
                    {question}
                  </button>
                ))}
              </div>
            )}
            {turns.map(({ question, answer, sources, status }, index) => (
              <div key={index} className="flex flex-col gap-3">
                <p className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm wrap-break-word text-white">
                  <span className="sr-only">You asked. </span>{question}
                </p>
                {answer && (
                  <p className="max-w-[95%] self-start rounded-2xl rounded-bl-sm bg-slate-100 px-4 py-3 text-sm leading-6 wrap-break-word whitespace-pre-wrap text-slate-800">
                    <span className="sr-only">WeRoad assistant. </span>{answerText(answer)}
                  </p>
                )}
                {sources.map((source) => (
                  <a
                    key={source.url}
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-full items-center gap-2 self-start rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:underline focus-visible:outline-2 focus-visible:outline-rose-700"
                  >
                    <ExternalLink aria-hidden="true" className="shrink-0" size={13} />
                    {source.title}
                  </a>
                ))}
                {status && <p role="status" className="text-sm text-slate-600">{status}</p>}
                {pending && index === turns.length - 1 && !answer && !status && (
                  <p role="status" className="text-sm text-slate-600">Checking the FAQs…</p>
                )}
              </div>
            ))}
          </div>
          <div aria-live="polite" className="sr-only">
            {!pending && turns.at(-1)?.answer && answerText(turns.at(-1)?.answer ?? "")}
          </div>
          <form
            className="flex items-center gap-2 border-t border-slate-100 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <label htmlFor="faq-question" className="sr-only">Your question</label>
            <input
              id="faq-question"
              className="min-w-0 flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-rose-700 disabled:opacity-70 sm:text-sm"
              type="text"
              placeholder="Ask a question"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={maxQuestionLength}
              disabled={availability !== true}
            />
            <button
              type="submit"
              aria-label="Send question"
              disabled={availability !== true || pending || !draft.trim()}
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-[#d62643] text-white hover:bg-[#b81d36] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500"
            >
              <ArrowUp aria-hidden="true" size={18} />
            </button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
