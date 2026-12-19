import { useEffect, useRef, useState } from 'react';
import { TEXT_CHECK_DELAY_MS, TEXT_CHECK_MIN_CHARS, type TextHints } from '@/api/textCheck';

/**
 * Checks the description a short while after the person stops typing.
 * Returns the latest hints, or null when there are none to show. Errors are ignored: hints are
 * optional and must never get in the way of sending a report.
 */
export function useTextHints(text: string, check: (text: string) => Promise<TextHints>): TextHints | null {
  const [hints, setHints] = useState<TextHints | null>(null);
  const lastChecked = useRef<string | null>(null);

  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed.length < TEXT_CHECK_MIN_CHARS) {
      setHints(null);
      lastChecked.current = null;
      return;
    }
    if (trimmed === lastChecked.current) return;
    let current = true;
    const timer = setTimeout(() => {
      lastChecked.current = trimmed;
      // Promise.resolve().then(...) also turns a sudden error into a rejected promise, which is ignored.
      Promise.resolve()
        .then(() => check(trimmed))
        .then((result) => {
          if (current) setHints(result.available ? result : null);
        })
        .catch(() => {
          if (current) setHints(null);
        });
    }, TEXT_CHECK_DELAY_MS);
    return () => {
      current = false; // a newer text is coming: ignore this answer
      clearTimeout(timer);
    };
  }, [text, check]);

  return hints;
}
