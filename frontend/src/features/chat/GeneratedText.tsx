import { Fragment } from 'react';

interface GeneratedTextProps {
  text: string;
}

// Word-by-word blur/fade reveal for assistant output, inspired by Aceternity's
// text-generate-effect without adding a motion dependency.
export function GeneratedText({ text }: GeneratedTextProps) {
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
