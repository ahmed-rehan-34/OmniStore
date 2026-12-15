import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";

interface BrowserTransition {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition: () => void;
}

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => BrowserTransition;
};

/** Animate view changes without delaying state updates or remounting the app. */
export function useViewNavigation() {
  const contentRef = useRef<HTMLElement>(null);
  const transitionRef = useRef<BrowserTransition | null>(null);
  const animationRef = useRef<Animation | null>(null);
  const requestRef = useRef(0);

  function cancelTransition() {
    requestRef.current += 1;
    transitionRef.current?.skipTransition();
    transitionRef.current = null;
    animationRef.current?.cancel();
    animationRef.current = null;
  }

  function transitionTo(update: () => void) {
    cancelTransition();
    const request = requestRef.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      update();
      return;
    }

    const transitionDocument = document as TransitionDocument;
    if (typeof transitionDocument.startViewTransition === "function") {
      const transition = transitionDocument.startViewTransition(() => {
        // A rapid second navigation supersedes the earlier snapshot callback.
        if (request !== requestRef.current) return;
        flushSync(update);
        window.scrollTo(0, 0);
      });
      transitionRef.current = transition;
      void transition.ready.catch(() => undefined);
      void transition.finished
        .catch(() => undefined)
        .then(() => {
          if (transitionRef.current === transition)
            transitionRef.current = null;
        });
      return;
    }

    // Older browsers still get a short entrance animation after the DOM commits.
    flushSync(update);
    window.scrollTo(0, 0);
    animationRef.current =
      contentRef.current?.animate?.(
        [
          { opacity: 0, transform: "translateY(9px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 260, easing: "cubic-bezier(.22, 1, .36, 1)" },
      ) ?? null;
  }

  useEffect(() => {
    return () => {
      requestRef.current += 1;
      transitionRef.current?.skipTransition();
      animationRef.current?.cancel();
    };
  }, []);

  return { contentRef, transitionTo, cancelTransition };
}
