import { Fragment, useEffect, useState } from 'react';

interface GeneratedTextProps {
  text: string;
  live?: boolean;
  interrupted?: boolean;
}

export function GeneratedText({
  text,
  live,
  interrupted = false,
}: GeneratedTextProps) {
  const [shown, setShown] = useState(1);
  const words = text.match(/\s*\S+\s*|\s+/g) ?? [];
  const progressive =
    live &&
    !interrupted &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const pending = progressive && shown < words.length;

  useEffect(() => {
    if (!pending) return;

    const timer = window.setInterval(() => {
      setShown((count) => count + 1);
    }, 100);

    return () => window.clearInterval(timer);
  }, [pending]);

  if (live !== undefined) {
    return (
      <span className="text-generate">
        {progressive
          ? words.slice(0, shown).map((word, index) => (
              <span key={index} className="text-generate-word">
                {word}
              </span>
            ))
          : text}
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
