"use client";

import { useState } from "react";

export default function Field({ id, label, icon, labelRight, password = false, ...input }) {
  const [show, setShow] = useState(false);

  return (
    <div className="group min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor={id}
          className="text-[12px] font-medium tracking-[0.01em] text-[#3a423d] transition-colors group-focus-within:text-[#0f5f4f]"
        >
          {label}
        </label>
        {labelRight}
      </div>
      <div className="relative mt-1.5">
        <span className="pointer-events-none absolute left-3 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center text-[#9aa19b] transition-colors group-focus-within:text-[#0f5f4f]">
          <i className={`${icon} text-[15px]`} />
        </span>
        <input
          id={id}
          name={id}
          aria-invalid="false"
          className={`field-input box-border h-11 w-full rounded-md pl-9 text-[13.5px] ${password ? "pr-11" : "pr-3"}`}
          {...input}
          type={password ? (show ? "text" : "password") : input.type}
        />
        {password && (
          <button
            type="button"
            aria-label={show ? "Hide password" : "Show password"}
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-[#7a827c] transition-colors hover:text-[#0c1210]"
          >
            <i className={`${show ? "ri-eye-off-line" : "ri-eye-line"} text-[16px]`} />
          </button>
        )}
      </div>
    </div>
  );
}