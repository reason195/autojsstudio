/** Shortens text to `max` chars, marking the cut with an ellipsis line. */
export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n…` : text;
}

/** Pretty-prints any value as JSON (falling back to `String`), optionally truncated. */
export function formatJson(value: unknown, max = Infinity): string {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    text = String(value);
  }
  return truncate(text, max);
}
