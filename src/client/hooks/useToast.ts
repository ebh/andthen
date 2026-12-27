import { useRef, useState } from "react";

import { announce } from "../platform/platformAnnounce";

export interface ToastMessage {
  text: string;
  undo?: () => void;
  /** A link to select and copy. The message then stays until it is closed. */
  link?: string;
  /** Where there is more to see or do about it. */
  page?: { href: string; label: string };
  /** Keeps the message until it is closed. */
  stays?: boolean;
}

const SHOWN_MS = 2600;
const SHOWN_WITH_UNDO_MS = 6000;
const SLOW_MS = 400;

export function useToast(): {
  message: ToastMessage | null;
  show: (message: ToastMessage) => void;
  close: () => void;
  /** Says what is being done, once the server has been slow enough for a person to wonder. */
  showWhile: <T>(text: string, work: Promise<T>) => Promise<T>;
} {
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  return {
    message,
    show: (next) => {
      clearTimeout(timer.current);
      setMessage(next);
      announce(next.text);
      if (next.link === undefined && next.stays !== true) {
        timer.current = setTimeout(
          () => {
            setMessage(null);
          },
          next.undo === undefined ? SHOWN_MS : SHOWN_WITH_UNDO_MS,
        );
      }
    },
    close: () => {
      clearTimeout(timer.current);
      setMessage(null);
    },
    showWhile: async (text, work) => {
      const slow = setTimeout(() => {
        clearTimeout(timer.current);
        setMessage({ text });
        announce(text);
      }, SLOW_MS);
      try {
        return await work;
      } finally {
        clearTimeout(slow);
        setMessage((shown) => (shown?.text === text ? null : shown));
      }
    },
  };
}
