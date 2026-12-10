/**
 * The AI Chat page. app.js renders <div id="ai-chat"> on #/ai and calls OYDChat.mount(el).
 * Each question goes to the server with aiContext(): the numbers for the current filters.
 * The answer streams back as OpenUI Lang and is drawn with ./library.jsx.
 */
/* global aiContext */
import { Renderer } from "@openuidev/react-lang";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { library } from "./library.jsx";

const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const ENDPOINT = window.OYD_AI_ENDPOINT || (LOCAL ? "http://localhost:3001/dashboard/api/ask-oyd" : "https://www.convertleads.xyz/dashboard/api/ask-oyd");

const STARTERS = [
  "What should I do this week?",
  "Which campaign has the worst return on ad spend?",
  "Is Meta or Google Ads doing better?",
  "How did revenue and ad cost move in this period?",
];

// Kept outside React so the conversation survives a filter change (app.js re-renders the page).
let history = [];

function Chat() {
  const [msgs, setMsgsState] = useState(history);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const end = useRef(null);
  const setMsgs = (m) => { history = m; setMsgsState(m); };

  useEffect(() => { if (msgs.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs.length]);

  async function ask(q) {
    const question = q.trim();
    if (!question || busy) return;
    const base = [...history, { role: "user", content: question }];
    setMsgs([...base, { role: "assistant", content: "" }]);
    setDraft(""); setError(null); setBusy(true);
    try {
      // text/plain keeps this a "simple" cross-origin request: no CORS preflight.
      const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ messages: base, context: aiContext() }) });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? `Request failed (${res.status})`);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += dec.decode(value, { stream: true });
        setMsgs([...base, { role: "assistant", content: text }]);
      }
    } catch (e) {
      setError(e.message || String(e));
      setMsgs(base.slice(0, -1));
    } finally { setBusy(false); }
  }

  const onAction = (e) => {
    if (e.type === "open_url" && typeof e.params?.url === "string") window.open(e.params.url, "_blank", "noopener");
    else if (e.humanFriendlyMessage) ask(e.humanFriendlyMessage);
  };

  return (
    <div className="ai">
      {msgs.length === 0 && (
        <div className="card ai-start">
          <h3>Ask your dashboard</h3>
          <div className="sub">Change the period or filters above and the answers follow them.</div>
          <div className="ai-starters">{STARTERS.map((s) => <button key={s} type="button" onClick={() => ask(s)}>{s}</button>)}</div>
        </div>
      )}
      {msgs.map((m, i) => m.role === "user"
        ? <div key={i} className="ai-q">{m.content}</div>
        : <div key={i}>
            {!m.content && <div className="ai-wait">Reading your numbers…</div>}
            <Renderer response={m.content} library={library} isStreaming={busy && i === msgs.length - 1} onAction={onAction} />
          </div>)}
      {error && <div className="ai-err">{error}</div>}
      <div ref={end} />
      <form className="ai-bar" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about revenue, ROAS, campaigns, creators…" aria-label="Ask your dashboard" />
        <button type="submit" disabled={busy || !draft.trim()} aria-label="Send">↑</button>
      </form>
    </div>
  );
}

let root = null;
function mount(el) {
  root?.unmount();  // app.js replaced the page HTML: start a fresh root on the new element
  root = createRoot(el);
  root.render(<Chat />);
}
window.OYDChat = { mount };
const el = document.getElementById("ai-chat");
if (el) mount(el);
