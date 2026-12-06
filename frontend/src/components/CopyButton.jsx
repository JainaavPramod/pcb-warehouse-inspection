import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";

let lastAnnouncement = "";

function legacyCopy(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export default function CopyButton({
  value,
  label = "Copy value",
  compact = false,
  className = "",
}) {
  const [status, setStatus] = useState("idle"); // idle | copied | failed
  const [liveMsg, setLiveMsg] = useState("");
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    if (!value) return;
    if (timerRef.current) clearTimeout(timerRef.current);

    let ok = false;
    try {
      await navigator.clipboard.writeText(String(value));
      ok = true;
    } catch {
      try {
        ok = legacyCopy(String(value));
      } catch {
        ok = false;
      }
    }

    let msg = ok ? "Copied" : "Copy failed";
    if (msg === lastAnnouncement) {
      msg += "\u00A0";
    }
    lastAnnouncement = msg;

    setStatus(ok ? "copied" : "failed");
    setLiveMsg("");
    requestAnimationFrame(() => setLiveMsg(msg));

    timerRef.current = setTimeout(() => {
      setStatus("idle");
      setLiveMsg("");
    }, 1800);
  }

  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={label}
        title={label}
        className={`inline-flex min-h-7 min-w-7 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
          status === "copied"
            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
            : status === "failed"
              ? "border-rose-300 bg-rose-50 text-rose-700"
              : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
        }`}
      >
        {status === "copied" ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
        ) : status === "failed" ? (
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        {!compact && (
          <span>{status === "copied" ? "Copied" : status === "failed" ? "Failed" : "Copy"}</span>
        )}
      </button>
      <span role="status" className="sr-only">
        {liveMsg}
      </span>
    </span>
  );
}
