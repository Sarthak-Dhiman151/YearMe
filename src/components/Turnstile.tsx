import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { turnstileSiteKey } from "../lib/supabase";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: Record<string, unknown>,
      ) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
  }
}

export default function Turnstile({
  onToken,
  theme = "dark",
}: {
  onToken: (token: string) => void;
  theme?: "light" | "dark";
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const node = container.current;
    if (!turnstileSiteKey || !node) return;
    let widgetId: string | undefined;
    let timeoutId: number | undefined;

    const fail = () => {
      setReady(false);
      setFailed(true);
      onToken("");
    };
    const renderWidget = () => {
      if (!node || !window.turnstile || widgetId) return;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      try {
        node.replaceChildren();
        widgetId = window.turnstile.render(node, {
          sitekey: turnstileSiteKey,
          theme,
          callback: (token: string) => onToken(token),
          "expired-callback": () => onToken(""),
          "error-callback": fail,
        });
        setReady(true);
        setFailed(false);
        node.dataset.widget = widgetId;
      } catch {
        fail();
      }
    };

    let script = document.querySelector<HTMLScriptElement>(
      "script[data-turnstile]",
    );
    if (!script) {
      script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = "true";
      document.head.append(script);
    }
    const onLoad = () => renderWidget();
    const onError = () => fail();
    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);
    if (window.turnstile) renderWidget();
    else {
      timeoutId = window.setTimeout(() => {
        if (!window.turnstile) fail();
      }, 15_000);
    }

    return () => {
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (widgetId) window.turnstile?.remove(widgetId);
      onToken("");
    };
  }, [attempt, onToken, theme]);

  if (!turnstileSiteKey) {
    return (
      <div className="captcha-note">
        <ShieldCheck size={15} />
        <span>Turnstile site key needed to enable submissions.</span>
      </div>
    );
  }
  return (
    <div className="captcha-wrap">
      <div ref={container} className="turnstile-box" />
      {failed && (
        <div className="captcha-failed">
          <p className="captcha-note error-text">
            Security check did not load. Check your connection and try again.
          </p>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => {
              document.querySelector("script[data-turnstile]")?.remove();
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            Retry security check
          </button>
        </div>
      )}
      {!ready && !failed && (
        <span className="captcha-note">
          <ShieldCheck size={15} /> Loading secure check…
        </span>
      )}
    </div>
  );
}
