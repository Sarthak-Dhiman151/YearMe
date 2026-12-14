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
}: {
  onToken: (token: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!turnstileSiteKey || !container.current) return;
    const render = () => {
      if (!container.current || !window.turnstile) return;
      setReady(true);
      const id = window.turnstile.render(container.current, {
        sitekey: turnstileSiteKey,
        theme: "light",
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => {
          setFailed(true);
          onToken("");
        },
      });
      container.current.dataset.widget = id;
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
    script.addEventListener("load", render);
    if (window.turnstile) render();
    const node = container.current;
    return () => {
      script?.removeEventListener("load", render);
      const id = node?.dataset.widget;
      if (id) window.turnstile?.remove(id);
      onToken("");
    };
  }, [onToken]);

  if (!turnstileSiteKey)
    return (
      <div className="captcha-note">
        <ShieldCheck size={15} /> Turnstile site key needed to enable
        submissions.
      </div>
    );
  return (
    <div className="captcha-wrap">
      <div ref={container} className="turnstile-box" />
      {failed && (
        <p className="captcha-note error-text">
          Captcha did not load. Please try again.
        </p>
      )}
      {!ready && (
        <span className="captcha-note">
          <ShieldCheck size={15} /> Loading secure check…
        </span>
      )}
    </div>
  );
}
