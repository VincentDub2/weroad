"use client";

import { ArrowDownLeft, ArrowLeft, ArrowUp, ExternalLink, MessageCircle, Square, SquarePen } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { Fragment, memo, useEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import { answerParts, maxQuestionLength, missingKeyMessage, type ChatEvent, type Recommendations } from "@/lib/agent/chat-events";
import { chatModels } from "@/lib/agent/chat-model";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SearchSession } from "@/app/catalog/use-search-session";
import { interruptedMessage } from "@/app/catalog/search-session";
import type { CurrentSearch } from "@/app/catalog/current-search";
import { searchBadges, suggestedQuestions } from "./chat-suggestions";

// Only the app's validated cards and FAQ sources can supply links or images.
const replyElements = ["p", "br", "strong", "em", "ol", "ul", "li", "h1", "h2", "h3", "h4", "h5", "h6"];

const ReplyText = memo(function ReplyText({ text, plain = false }: { text: string; plain?: boolean }) {
  return (
    <Markdown skipHtml allowedElements={plain ? [] : replyElements} unwrapDisallowed>
      {text}
    </Markdown>
  );
});

function SearchBadges({ filters }: { filters: CurrentSearch }) {
  const badges = searchBadges(filters);
  if (!badges.length) return null;
  return (
    <div role="group" aria-label="Your search"
      className="mx-auto flex max-h-24 w-full max-w-3xl shrink-0 flex-wrap items-center justify-center gap-1.5 overflow-y-auto px-4 py-2">
      {badges.map(label => (
        <Badge key={label} variant="secondary" className="h-auto max-w-full px-3 py-1">
          <span className="truncate" title={label}>{label}</span>
        </Badge>
      ))}
    </div>
  );
}

function ChatSuggestions({ filters, disabled, onSelect }: {
  filters: CurrentSearch;
  disabled: boolean;
  onSelect: (question: string) => void;
}) {
  const [questions] = useState(() => suggestedQuestions(filters));
  return (
    <div role="group" aria-label="Suggested questions" className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4">
      {questions.map(question => (
        <Button key={question} type="button" variant="outline" disabled={disabled}
          className="h-auto min-h-11 cursor-pointer justify-between rounded-2xl px-4 py-3 text-left whitespace-normal"
          onClick={() => onSelect(question)}>
          {question}
          <ArrowDownLeft aria-hidden="true" data-icon="inline-end" />
        </Button>
      ))}
    </div>
  );
}

function WelcomeSkeleton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 150);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return (
    <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-5">
      <Skeleton className="h-8 w-5/6 max-w-lg motion-reduce:animate-none sm:h-9" />
      <Skeleton className="h-4 w-2/3 max-w-sm motion-reduce:animate-none" />
    </div>
  );
}

export function TripAssistant({ chat, renderRecommendations, inspector }: {
  chat: SearchSession;
  renderRecommendations: (cards: Recommendations) => ReactNode;
  inspector: ReactNode;
}) {
  const { session: { filters, turns, draft, open, streaming: pending }, setOpen, setDraft, start, stop, finish, receive } = chat;
  const [availability, setAvailability] = useState<boolean | "error" | null>(null);
  const composer = useRef<HTMLInputElement>(null);
  const [unavailable, setUnavailable] = useState(missingKeyMessage);
  const followReply = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = scroller.current;
    if (element && followReply.current) element.scrollTop = element.scrollHeight;
  }, [turns, open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch("/api/chat", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const { enabled, message } = await response.json();
        if (!controller.signal.aborted) setUnavailable(message ?? missingKeyMessage);
        if (!controller.signal.aborted) setAvailability(Boolean(enabled));
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailability("error");
      });
    return () => controller.abort();
  }, [open]);

  async function send(question: string) {
    if (availability !== true || !question.trim()) return;
    followReply.current = true;
    const turn = start(question.trim());
    if (!turn) return;
    const { controller, sessionId, model, currentSearch, continuation, activityChecks } = turn;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, model, question: question.trim(), currentSearch, continuation, activityChecks }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const { message } = await response.json();
        finish(controller, message ?? interruptedMessage);
        return;
      }
      if (!response.body) throw new Error();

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

  const showWelcome = !turns.length && (availability === null || availability === true);
  const latest = turns.at(-1);
  const cleanup = !chat.cleaning && !!chat.session.pendingDeletion?.length && (
    <div role="alert" className="mx-auto flex items-center gap-2 px-4 text-sm text-rose-800">
      Previous chat memory could not be deleted.
      <Button variant="link" onClick={chat.retryDeletion}>Retry cleanup</Button>
    </div>
  );

  return (
    <aside className="catalog-chat">
      {!open && cleanup}
      {!open ? (
        <Button
          ref={trigger}
          type="button"
          className="cursor-pointer rounded-full bg-[#d62643] text-white hover:bg-[#b81d36]"
          onClick={() => {
            followReply.current = true;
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
          className="flex min-h-0 flex-1 flex-col outline-none"
        >
          <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-3 sm:px-7">
            <Button
              type="button"
              variant="ghost"
              className="cursor-pointer rounded-full"
              onClick={() => {
                setOpen(false);
                requestAnimationFrame(() => trigger.current?.focus());
              }}
            >
              <ArrowLeft aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Back to search</span>
            </Button>
            <div className="flex items-center gap-3">
              <h1 id="trip-chat-title" className="sr-only text-base font-bold tracking-tight md:not-sr-only">
                <span className="text-[#b91f38]">WeRoad</span> trip assistant
              </h1>
              <Select value={chat.session.model} onValueChange={chat.setModel} disabled={pending}>
                <SelectTrigger aria-label="Chat model" className="cursor-pointer rounded-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectGroup>
                    {chatModels.map(({ id, label }) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <AlertDialog.Root>
              <AlertDialog.Trigger asChild>
                <Button type="button" variant="outline" className="cursor-pointer rounded-full"
                  disabled={!turns.length && !draft}>
                  <SquarePen aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">New chat</span>
                </Button>
              </AlertDialog.Trigger>
              <AlertDialog.Portal>
                <AlertDialog.Overlay className="fixed inset-0 z-50 bg-slate-950/40" />
                <AlertDialog.Content
                  className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-xl"
                  onCloseAutoFocus={event => {
                    event.preventDefault();
                    composer.current?.focus();
                  }}
                >
                  <AlertDialog.Title className="text-lg font-bold">Start a new chat?</AlertDialog.Title>
                  <AlertDialog.Description className="my-4 text-sm leading-6 text-slate-600">
                    This clears your messages, trip cards and the assistant’s memory. Your search stays the same.
                  </AlertDialog.Description>
                  <div className="flex justify-end gap-2">
                    <AlertDialog.Cancel asChild><Button variant="outline">Cancel</Button></AlertDialog.Cancel>
                    <AlertDialog.Action asChild>
                      <Button variant="destructive" onClick={chat.newChat}>Start new chat</Button>
                    </AlertDialog.Action>
                  </div>
                </AlertDialog.Content>
              </AlertDialog.Portal>
            </AlertDialog.Root>
          </header>
          {cleanup}
          {!!turns.length && <SearchBadges filters={filters} />}
          {availability === null && <p role="status" className="sr-only">Checking chat availability…</p>}

          <div
            ref={scroller}
            onScroll={event => {
              const el = event.currentTarget;
              followReply.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
            }}
            className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            <div
              aria-label="Conversation"
              role="log"
              aria-live="off"
              className="mx-auto max-w-3xl space-y-9 px-4 py-6 sm:px-6 sm:py-10"
            >
              {availability === false && (
                <div role="status" className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                  <p className="font-semibold text-slate-950">Chat is unavailable</p>
                  <p>{unavailable}</p>
                </div>
              )}
              {availability === "error" && (
                <p role="status" className="text-sm text-slate-600">Chat is unavailable right now. Reopen chat to try again.</p>
              )}
              {turns.map(({ question, answer, sources, status, recommendations }, index) => (
                <div key={index} className="flex flex-col gap-4">
                  <p className="max-w-[85%] self-end rounded-3xl bg-[#f3f5f8] px-5 py-3 leading-6 wrap-anywhere">
                    <span className="sr-only">You asked. </span>{question}
                  </p>
                  {(answer || recommendations) && <span className="sr-only">WeRoad assistant. </span>}
                  {Array.from(answerParts(answer, recommendations), ({ text, card }) => (
                    <Fragment key={card?.id ?? "tail"}>
                      {text.trim() && (
                        <div className="chat-reply w-full max-w-prose leading-7 wrap-anywhere">
                          <ReplyText text={text.trim()} />
                        </div>
                      )}
                      {card && recommendations && renderRecommendations({ filters: recommendations.filters, trips: [card] })}
                    </Fragment>
                  ))}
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
          </div>
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {!pending && latest?.answer && Array.from(answerParts(latest.answer, latest.recommendations), ({ text }, i) => (
              <Fragment key={i}><ReplyText text={text.trim()} plain />{" "}</Fragment>
            ))}
          </div>
          {showWelcome && (
            <div className="mb-5 flex min-h-0 flex-col gap-2 overflow-y-auto py-1 sm:gap-3">
              <div className="relative">
                <div className={cn("px-5 text-center", availability === null && "invisible")}>
                  <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">What’s on your travel wish list?</h2>
                  <p className="mt-2 text-slate-600">Choose a question to edit or write your own.</p>
                </div>
                {availability === null && <WelcomeSkeleton />}
              </div>
              <SearchBadges filters={filters} />
              <ChatSuggestions filters={filters} disabled={availability !== true} onSelect={question => {
                setDraft(question);
                composer.current?.focus();
              }} />
            </div>
          )}
          <form
            className="mx-auto flex w-[calc(100%-2rem)] max-w-[45rem] items-center gap-2 rounded-[2rem] border border-slate-300 bg-white p-2 pl-5 shadow-sm focus-within:ring-2 focus-within:ring-rose-700"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <label htmlFor="faq-question" className="sr-only">Your question</label>
            <input
              ref={composer}
              id="faq-question"
              className="min-w-0 flex-1 py-2 text-base outline-none disabled:opacity-70"
              type="text"
              placeholder="Ask about your next trip"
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
          <p className="mt-2 text-center text-xs text-slate-500">Prices and availability are simulated.</p>
          {showWelcome && <div className="flex-1" />}
        </section>
      )}
      {open && <div className="mx-auto max-h-[35dvh] w-full max-w-3xl overflow-y-auto px-4 pb-2">{inspector}</div>}
    </aside>
  );
}
