"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  NOTIFICATIONS,
  GROUPS,
  TYPE_FILTERS,
  TYPE_STYLE,
  STORAGE_KEY,
} from "./notificationsData";

const defaultUnread = () => NOTIFICATIONS.filter((n) => n.unread).map((n) => n.id);

export default function NotificationsView() {
  const [unreadIds, setUnreadIds] = useState(defaultUnread);
  const [view, setView] = useState("all");
  const [type, setType] = useState("All types");

  // read state is stored locally (demo)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setUnreadIds(JSON.parse(saved));
    } catch {}
  }, []);

  const persist = (next) => {
    setUnreadIds(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const toggle = (id) =>
    persist(unreadIds.includes(id) ? unreadIds.filter((x) => x !== id) : [...unreadIds, id]);
  const markAll = () => persist([]);

  const unreadCount = unreadIds.length;

  const visible = useMemo(
    () =>
      NOTIFICATIONS.filter((n) => {
        if (view === "unread" && !unreadIds.includes(n.id)) return false;
        if (type !== "All types" && n.type !== type) return false;
        return true;
      }),
    [view, type, unreadIds]
  );

  return (
    <>
      {/* page header */}
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">workspace · notifications</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">{unreadCount} unread</span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              Every change that needs a human.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Incidents, approvals, releases and connection problems in one chronological feed. Notifications never replace the approval queue — a decision still has to be made on the incident itself.
            </p>
          </div>

          <div className="flex flex-none flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={markAll}
              disabled={unreadCount === 0}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0c1210] transition-colors hover:border-[#0f5f4f]/40 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <i className="ri-check-double-line text-[13px]" />
              Mark all as read
            </button>
            <Link
              href="/settings"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
            >
              <i className="ri-settings-3-line text-[13px]" />
              Notification preferences
            </Link>
          </div>
        </div>
      </div>

      {/* body */}
      <div className="px-4 py-5 lg:px-8 lg:py-6">
        <div className="console-panel overflow-hidden">
          {/* filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
            <div className="flex items-center gap-1 rounded-full border border-[var(--line-strong)] bg-[#f7f5ef] px-1 py-1">
              {[
                { key: "all", label: "All", count: NOTIFICATIONS.length },
                { key: "unread", label: "Unread", count: unreadCount },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={view === t.key}
                  onClick={() => setView(t.key)}
                  className={`cursor-pointer whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    view === t.key ? "bg-[#0c1210] text-[#f4f2ec]" : "text-[#5d6660] hover:text-[#0c1210]"
                  }`}
                >
                  {t.label}
                  <span className="mono ml-1.5 text-[9.5px] opacity-70">{t.count}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {TYPE_FILTERS.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={type === t}
                  onClick={() => setType(t)}
                  className={`cursor-pointer whitespace-nowrap rounded-[3px] border px-2 py-[3px] text-[10.5px] transition-colors ${
                    type === t
                      ? "border-[#0f5f4f]/35 bg-[#dfeae4]/70 text-[#0f5f4f]"
                      : "border-[var(--line-strong)] text-[#6d756f] hover:text-[#0c1210]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* groups */}
          {GROUPS.map((g) => {
            const items = visible.filter((n) => n.group === g);
            if (items.length === 0) return null;
            return (
              <section key={g}>
                <div className="flex items-center justify-between border-b border-[var(--line)] bg-[#f7f5ef] px-4 py-1.5">
                  <span className="mono-label text-[#8a918b]">{g}</span>
                  <span className="mono text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
                    {items.length} event{items.length === 1 ? "" : "s"}
                  </span>
                </div>
                <ul>
                  {items.map((n) => {
                    const unread = unreadIds.includes(n.id);
                    const ts = TYPE_STYLE[n.type];
                    return (
                      <li
                        key={n.id}
                        className={`relative border-b border-[var(--line)] transition-colors last:border-0 hover:bg-white ${
                          unread ? "bg-[#0f5f4f]/[0.028]" : ""
                        }`}
                      >
                        <Link
                          href={n.href}
                          aria-label={`${n.type}: ${n.title}`}
                          className="absolute inset-0 z-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0f5f4f]"
                        />
                        <div className="pointer-events-none flex items-start gap-3 px-4 py-3.5">
                          <span
                            className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-[4px] border"
                            style={{
                              borderColor: `rgba(${ts.color}, 0.2)`,
                              backgroundColor: `rgba(${ts.color}, 0.06)`,
                              color: `rgb(${ts.color})`,
                            }}
                          >
                            <i className={`${ts.icon} text-[12px]`} />
                          </span>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-[12.5px] leading-snug ${
                                unread ? "font-medium text-[#0c1210]" : "text-[#4c544f]"
                              }`}
                            >
                              {n.title}
                            </p>
                            <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#8a918b]">{n.body}</p>
                            <p className="mono mt-1.5 flex flex-wrap items-center gap-x-2 text-[9px] uppercase tracking-[0.08em] text-[#a8ada7]">
                              <span className="text-[#6d756f]">{n.scope}</span>
                              <span>·</span>
                              <span>{n.meta}</span>
                            </p>
                          </div>

                          <div className="flex flex-none items-center gap-2">
                            <span className="mono hidden text-[9.5px] text-[#a8ada7] sm:block">{n.time}</span>
                            {unread && <span className="dotm" style={{ backgroundColor: "#c1441d" }} />}
                            <button
                              type="button"
                              aria-label={`Mark ${n.title} as ${unread ? "read" : "unread"}`}
                              onClick={() => toggle(n.id)}
                              className="pointer-events-auto relative z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[3px] text-[#a8ada7] transition-colors hover:bg-[#0c1210]/[0.05] hover:text-[#0c1210]"
                            >
                              <i className={`${unread ? "ri-mail-check-line" : "ri-mail-unread-line"} text-[12px]`} />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        <p className="mono mt-3 text-[9px] uppercase tracking-[0.1em] text-[#a8ada7]">
          read state is stored locally for this demo · members receive incident and release notices only
        </p>
      </div>
    </>
  );
}