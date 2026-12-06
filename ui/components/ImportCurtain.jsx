import React from "react";
import { Spinner } from "./Primitives.jsx";

export function ImportCurtain({ curtain, onDismiss }) {
  if (!curtain) return null;
  return (
    <div
      className={"import-curtain phase-" + curtain.phase}
      role="status"
      aria-live="polite"
      onClick={() => {
        if (curtain.phase === "show") onDismiss?.();
      }}
    >
      <div className="ic-glow" aria-hidden="true" />
      <div className="ic-center">
        <div className="ic-emblem-wrap">
          <span className="ic-ring" aria-hidden="true" />
          <div className="ic-emblem"><span>广</span></div>
        </div>
        <div className="ic-copy" key={curtain.phase === "loading" ? "loading" : "ready"}>
          <h2>{curtain.phase === "loading" ? curtain.weekText : `广职课表 · ${curtain.weekText}`}</h2>
          <p className="ic-sub">
            {curtain.phase === "loading" && <Spinner size={13} />}
            <span>{curtain.sub}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
