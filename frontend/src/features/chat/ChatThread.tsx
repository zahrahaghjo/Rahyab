import { Bot, Headset, Send, UserRound } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '../../components/common/Button';
import { formatTime } from '../../utils/formatDate';
import {
  addMockCaseMessage,
  createPassengerMessage,
  getMockCaseMessages,
} from './mock';
import type { CaseMessage } from './types';

interface ChatThreadProps {
  caseId: string;
}

export function ChatThread({ caseId }: ChatThreadProps) {
  const [messages, setMessages] = useState<CaseMessage[]>(() =>
    getMockCaseMessages(caseId),
  );
  const [draft, setDraft] = useState('');

  function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;

    const message = createPassengerMessage(caseId, content);
    addMockCaseMessage(caseId, message);
    setMessages((current) => [...current, message]);
    setDraft('');
  }

  return (
    <div className="flex flex-1 flex-col">
      <ol
        aria-label="پیام‌های پرونده"
        className="flex flex-1 flex-col gap-4 bg-gradient-to-b from-page/50 to-transparent p-4 md:p-5"
      >
        {messages.map((message) => {
          const isPassenger = message.sender === 'passenger';
          const isAssistant = message.sender === 'assistant';
          const isAgent = message.sender === 'support_agent';
          return (
            <li
              key={message.id}
              className={`flex max-w-[90%] flex-col gap-1.5 sm:max-w-[78%] ${
                isPassenger ? 'self-end items-end' : 'self-start items-start'
              }`}
            >
              <div className="flex items-center gap-1.5 px-1 text-[11px] text-muted">
                {!isPassenger && (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-soft text-brand">
                    {isAssistant ? (
                      <Bot size={12} aria-hidden="true" />
                    ) : isAgent ? (
                      <Headset size={12} aria-hidden="true" />
                    ) : (
                      <UserRound size={12} aria-hidden="true" />
                    )}
                  </span>
                )}
                <span className="font-medium">{message.sender_name}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={message.created_at}>
                  {formatTime(message.created_at)}
                </time>
              </div>
              <div
                className={`px-4 py-3 text-sm leading-7 shadow-sm ${
                  isPassenger
                    ? 'rounded-2xl rounded-bl-md bg-gradient-to-br from-brand to-brand-strong text-white'
                    : 'rounded-2xl rounded-br-md border border-line/80 bg-surface text-ink'
                }`}
              >
                {message.content}
              </div>
            </li>
          );
        })}
      </ol>

      <form
        onSubmit={handleSend}
        className="flex items-end gap-2 border-t border-line/80 bg-surface p-4"
      >
        <label htmlFor="message" className="sr-only">
          متن پیام
        </label>
        <textarea
          id="message"
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="پیام خود را بنویسید..."
          className="min-h-12 flex-1 resize-none rounded-xl border border-line bg-page/50 px-4 py-3 text-sm leading-6 text-ink transition-colors placeholder:text-muted/60 hover:border-brand/30 focus:border-brand focus:bg-surface focus:outline-none focus:ring-4 focus:ring-brand/10"
        />
        <Button
          type="submit"
          disabled={!draft.trim()}
          aria-label="ارسال پیام"
          className="shrink-0 px-3.5"
        >
          <Send aria-hidden="true" />
          <span className="hidden sm:inline">ارسال</span>
        </Button>
      </form>
    </div>
  );
}
