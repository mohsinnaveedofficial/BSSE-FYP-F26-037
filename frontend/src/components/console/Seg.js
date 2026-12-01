"use client";

import { useState } from "react";

export default function Seg({ options, label, className = "", nowrap = false }) {
  const [on, setOn] = useState(options[0]);
  return (
    <div className={`tb-seg ${className}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          data-on={o === on}
          onClick={() => setOn(o)}
          className={`cursor-pointer ${nowrap ? "whitespace-nowrap" : ""}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}