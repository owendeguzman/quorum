import { useCallback, useEffect, useState } from "react";

/** A short message at the bottom of the screen, for refusals ("It's booked from 10:00.") and confirmations. */
export function useToast() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return;
    // Each new message restarts the 4 second timer
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  return { message, show: useCallback((text: string) => setMessage(text), []) };
}
