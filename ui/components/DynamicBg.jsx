import React from "react";

// Pure-CSS GPU-accelerated ambient dynamic background layer
export function DynamicBg({ mode }) {
  if (!mode || mode === "none" || mode === "kenburns") return null;

  if (mode === "aurora") {
    return (
      <div className="dyn-bg dyn-aurora" aria-hidden="true">
        <span className="da-band b1" />
        <span className="da-band b2" />
        <span className="da-band b3" />
      </div>
    );
  }

  if (mode === "mesh") {
    return (
      <div className="dyn-bg dyn-mesh" aria-hidden="true">
        <span className="dm-blob m1" />
        <span className="dm-blob m2" />
        <span className="dm-blob m3" />
      </div>
    );
  }

  if (mode === "starfield") {
    return (
      <div className="dyn-bg dyn-starfield" aria-hidden="true">
        <span className="ds-p p1" />
        <span className="ds-p p2" />
        <span className="ds-p p3" />
        <span className="ds-p p4" />
        <span className="ds-p p5" />
        <span className="ds-p p6" />
        <span className="ds-p p7" />
        <span className="ds-p p8" />
      </div>
    );
  }

  if (mode === "waves") {
    return (
      <div className="dyn-bg dyn-waves" aria-hidden="true">
        <span className="dw-wave w1" />
        <span className="dw-wave w2" />
        <span className="dw-wave w3" />
      </div>
    );
  }

  return null;
}
