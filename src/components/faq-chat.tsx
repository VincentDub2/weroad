"use client";

import { ArrowUp, ExternalLink, MessageCircle, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { maxQuestionLength, missingKeyMessage, type ChatEvent } from "@/lib/faq/chat-events";
import { Button } from "@/components/ui/button";
import { interruptedMessage, type SearchSession } from "@/app/catalog/search-session";

const suggestions = ["Help me find a trip", "Are flights included?"];

export function FaqChat({ chat, children, inspector, onClose }: {
  chat: SearchSession;
  children: ReactNode;
  inspector: ReactNode;
  onClose: () => void;
}) {
  const { session: { turns, draft, open, streaming: pending }, setOpen, setDraft, start, stop, finish, receive } = chat;
  const [availability, setAvailability] = useState<boolean | "error" | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = scroller.current;
    if (element && transcript.current) {
      element.scrollTop = transcript.current.offsetHeight - element.clientHeight;
    }
  }, [turns, pending]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch("/api/chat", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const { enabled } = await response.json();
        if (!controller.signal.aborted) setAvailability(Boolean(enabled));
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailability("error");
      });
    return () => controller.abort();
  }, [open]);

  async function send(question: string) {
    if (availability !== true || !question.trim()) return;
    const turn = start(question.trim());
    if (!turn) return;
    const { controller, sessionId, currentSearch, history, activityChecks } = turn;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, question: question.trim(), currentSearch, history, activityChecks }),
        signal: controller.signal,
      });
      if (response.status === 503 && !controller.signal.aborted) {
        setAvailability(false);
        finish(controller, "Chat is unavailable.");
        return;
      }
      if (!response.ok || !response.body) throw new Error();

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line) receive(controller, JSON.parse(line) as ChatEvent);
        }
      }
    } catch {
      // A manual stop or reset has already finalized its turn.
    } finally {
      finish(controller, interruptedMessage);
    }
  }

  return (
    <aside className="catalog-chat">
      {!open ? (
        <Button
          ref={trigger}
          type="button"
          className="cursor-pointer rounded-full bg-[#d62643] text-white hover:bg-[#b81d36]"
          onClick={() => {
            setAvailability(null);
            setOpen(true);
            requestAnimationFrame(() => panel.current?.focus());
          }}
        >
          <MessageCircle aria-hidden="true" size={17} />
          Refine your search in chat
        </Button>
      ) : (
        <section
          ref={panel}
          tabIndex={-1}
          aria-labelledby="trip-chat-title"
          className="flex h-[min(34rem,75dvh)] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-950 shadow-sm focus-visible:outline-2 focus-visible:outline-rose-700"
        >
          <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-5">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-700">
              <MessageCircle aria-hidden="true" size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 id="trip-chat-title" className="text-base font-bold tracking-tight">WeRoad trip assistant</h2>
              <p className="mt-0.5 text-sm text-slate-600">Find trip ideas, change your search or ask a question.</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close chat"
              className="shrink-0 cursor-pointer rounded-full"
              onClick={() => {
                setOpen(false);
                onClose();
                requestAnimationFrame(() => trigger.current?.focus());
              }}
            >
              <X aria-hidden="true" size={19} />
            </Button>
          </div>

          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div
              ref={transcript}
              aria-label="Conversation"
              role="log"
              aria-live={pending ? "off" : "polite"}
              className="space-y-5 px-4 py-4 sm:px-5 sm:py-5"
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
                      <span className="sr-only">WeRoad assistant. </span>{answer}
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
                    <p role="status" className="text-sm text-slate-600">Working on your request…</p>
                  )}
                </div>
              ))}
            </div>
            {children && <div className="catalog-chat-results px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>}
          </div>
          <div aria-live="polite" className="sr-only">
            {!pending && turns.at(-1)?.answer}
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
            {pending ? (
              <Button type="button" variant="outline" size="icon" aria-label="Stop reply"
                className="size-10 shrink-0 cursor-pointer rounded-full" onClick={stop}>
                <Square aria-hidden="true" size={16} />
              </Button>
            ) : (
              <button
                type="submit"
                aria-label="Send question"
                disabled={availability !== true || pending || !draft.trim()}
                className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-[#d62643] text-white hover:bg-[#b81d36] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500"
              >
                <ArrowUp aria-hidden="true" size={18} />
              </button>
            )}
          </form>
        </section>
      )}
      {open && inspector}
    </aside>
  );
}
