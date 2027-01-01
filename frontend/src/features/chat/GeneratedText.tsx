import { Fragment, useEffect, useState } from 'react';

interface GeneratedTextProps {
  text: string;
  live?: boolean;
}

export function GeneratedText({ text, live }: GeneratedTextProps) {
  const [shown, setShown] = useState(1);
  const words = text.match(/\s*\S+\s*/g) ?? [];
  const progressive =
    live && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const pending = progressive && shown < words.length;
  // Smooth bursts of SSE deltas without delaying the network reader.
  const step = Math.max(1, Math.ceil(words.length / 30));
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => setShown((n) => n + step), 55);
    return () => window.clearInterval(timer);
  }, [pending, step]);

  if (live !== undefined) {
    return (
      <span className="text-generate">
        {pending ? words.slice(0, shown).join('') : text}
      </span>
    );
  }

  return (
    <span className="text-generate">
      {text.split(/(\s+)/).map((token, index) => {
        if (!token) return null;
        if (/^\s+$/.test(token)) {
          return <Fragment key={index}>{token}</Fragment>;
        }
        return (
          <span
            key={index}
            className="text-generate-word"
            style={{ animationDelay: `${(index % 6) * 30}ms` }}
          >
            {token}
          </span>
        );
      })}
    </span>
  );
}
