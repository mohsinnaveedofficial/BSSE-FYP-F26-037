"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import RepositoryTable, {
  availableRepositories,
  initialRepositories,
} from "./RepositoryTable";

const STORAGE_KEY = "opsintel-connected-repositories";
const initialNames = initialRepositories.map(({ name }) => name);
const initialSnapshot = JSON.stringify(initialNames);
const repositoryChangeEvent = "opsintel-repositories-changed";
let memoryConnectedNames = initialNames;
let connectedNamesInitialized = false;

function parseConnectedNames(snapshot) {
  try {
    const savedNames = JSON.parse(snapshot);
    if (Array.isArray(savedNames) && savedNames.every((name) => typeof name === "string")) {
      return [
        ...new Set([
          ...initialNames,
          ...availableRepositories
            .filter(({ name }) => savedNames.includes(name))
            .map(({ name }) => name),
        ]),
      ];
    }
  } catch {
    return initialNames;
  }
  return initialNames;
}

function getConnectedSnapshot() {
  if (!connectedNamesInitialized) {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) memoryConnectedNames = parseConnectedNames(saved);
    } catch {
      memoryConnectedNames = initialNames;
    }
    connectedNamesInitialized = true;
  }
  return JSON.stringify(memoryConnectedNames);
}

function subscribeToConnectedNames(onChange) {
  window.addEventListener("storage", onChange);
  window.addEventListener(repositoryChangeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(repositoryChangeEvent, onChange);
  };
}

function saveConnectedNames(names) {
  memoryConnectedNames = names;
  let saved = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(names));
  } catch {
    saved = false;
  }
  window.dispatchEvent(new Event(repositoryChangeEvent));
  return saved;
}

export default function RepositoryManager() {
  const connectedSnapshot = useSyncExternalStore(
    subscribeToConnectedNames,
    getConnectedSnapshot,
    () => initialSnapshot,
  );
  const connectedNames = parseConnectedNames(connectedSnapshot);
  const [selectedNames, setSelectedNames] = useState([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState("");
  const syncTimer = useRef(null);

  const repositories = [
    ...initialRepositories,
    ...availableRepositories.filter(({ name }) => connectedNames.includes(name)),
  ];
  const availableToConnect = availableRepositories.filter(
    ({ name }) => !connectedNames.includes(name),
  );

  useEffect(() => {
    return () => clearTimeout(syncTimer.current);
  }, []);

  useEffect(() => {
    if (!connectOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setConnectOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [connectOpen]);

  function toggleSelection(name) {
    setSelectedNames((current) =>
      current.includes(name)
        ? current.filter((selected) => selected !== name)
        : [...current, name],
    );
  }

  function connectSelected() {
    const selected = availableToConnect.filter(({ name }) => selectedNames.includes(name));
    if (selected.length === 0) return;

    const saveSucceeded = saveConnectedNames([
      ...new Set([...connectedNames, ...selected.map(({ name }) => name)]),
    ]);
    setSelectedNames([]);
    setConnectOpen(false);
    setNotice(`${selected.map(({ name }) => name).join(", ")} queued for analysis. No repository files were changed.${saveSucceeded ? "" : " This browser could not save the selection, so it will be temporary."}`);
  }

  function requestResync() {
    if (syncing) return;
    setSyncing(true);
    setNotice(
      `Re-sync queued for ${repositories.length} repositories. Live GitHub sync is not configured in this frontend.`,
    );
    syncTimer.current = setTimeout(() => setSyncing(false), 1200);
  }

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[#fbf9f4]">
        <div className="flex flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:justify-between lg:gap-10 lg:px-8 lg:py-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-[#0f5f4f]" />
              <span className="mono-label text-[#8a918b]">repositories</span>
              <span className="mono ml-1 text-[10px] text-[#a8ada7]">
                {repositories.length} connected
              </span>
            </div>
            <h1 className="display mt-2.5 text-[26px] leading-[1.08] tracking-[-0.02em] text-[#0c1210] lg:text-[30px]">
              What OpsIntel is watching.
            </h1>
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.65] text-[#5d6660]">
              Each repository is analysed on connection. Generated manifests, pipelines and
              telemetry wiring stay proposals until you approve them.
            </p>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={requestResync}
              disabled={syncing}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[12px] text-[#0c1210] transition-colors hover:bg-white disabled:cursor-wait disabled:opacity-60"
            >
              <i className={`ri-refresh-line text-[13px] ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Queueing…" : "Re-sync"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedNames([]);
                setConnectOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[12px] font-medium text-[#f4f2ec] transition-colors hover:bg-[#0f5f4f]"
            >
              <i className="ri-add-line text-[13px]" />
              Connect repository
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="mx-4 mt-4 flex items-start gap-2 rounded-[4px] border border-[#b8d5c9] bg-[#e6f0eb] px-3 py-2 text-[12px] text-[#285c4c] lg:mx-8"
        >
          <i className="ri-information-line mt-0.5 text-[14px]" />
          <p className="min-w-0 flex-1">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="cursor-pointer text-[#52776a] hover:text-[#0c1210]"
            aria-label="Dismiss message"
          >
            <i className="ri-close-line text-[15px]" />
          </button>
        </div>
      )}

      <RepositoryTable repositories={repositories} />

      {connectOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0c1210]/50 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConnectOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="connect-repository-title"
            className="max-h-[min(640px,90vh)] w-full max-w-[560px] overflow-y-auto rounded-[6px] border border-[var(--line-strong)] bg-[#fbf9f4] shadow-[0_24px_70px_rgba(12,18,16,0.28)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
              <div>
                <p className="mono-label text-[#8a918b]">GitHub · northwind-labs</p>
                <h2
                  id="connect-repository-title"
                  className="mt-1 text-[18px] font-medium tracking-[-0.02em] text-[#0c1210]"
                >
                  Connect a repository
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConnectOpen(false)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-[#8a918b] hover:bg-[#efede6] hover:text-[#0c1210]"
                aria-label="Close dialog"
              >
                <i className="ri-close-line text-[17px]" />
              </button>
            </div>
            <p className="mono px-5 py-3 text-[9px] uppercase tracking-[0.1em] text-[#8a918b]">
              Read-only scope requested · write scope is granted per repository
            </p>
            <ul className="space-y-1 px-3">
              {availableToConnect.map((repository) => {
                const selected = selectedNames.includes(repository.name);
                return (
                  <li key={repository.name}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleSelection(repository.name)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-[4px] border px-3 py-2.5 text-left transition-colors ${
                        selected
                          ? "border-[#8bb7a5] bg-[#e8f1ec]"
                          : "border-transparent hover:border-[var(--line)] hover:bg-white"
                      }`}
                    >
                      <span className="flex h-5 w-5 flex-none items-center justify-center rounded-[3px] border border-[var(--line-strong)] bg-white text-[#0f5f4f]">
                        {selected && <i className="ri-check-line text-[13px]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-medium text-[#0c1210]">
                          {repository.name}
                        </span>
                        <span className="mono mt-0.5 block truncate text-[9.5px] text-[#8a918b]">
                          {repository.stack[0]} · private · sample repository
                        </span>
                      </span>
                      <span className="mono text-[9px] text-[#8a918b]">
                        {repository.meta.split(" · ")[0]}
                      </span>
                    </button>
                  </li>
                );
              })}
              {availableToConnect.length === 0 && (
                <li className="px-3 py-7 text-center">
                  <p className="text-[13px] text-[#4c544f]">All sample repositories are connected.</p>
                  <p className="mono mt-1 text-[9px] text-[#8a918b]">
                    Live repository discovery is not configured in this frontend.
                  </p>
                </li>
              )}
            </ul>
            <div className="mx-5 mt-3 border-t border-[var(--line)] pt-3">
              <p className="text-[11.5px] leading-[1.6] text-[#5d6660]">
                OpsIntel will analyse the module graph and propose setup changes. No files are
                written back to the repository.
              </p>
              <div className="mt-4 flex items-center justify-between gap-3 pb-4">
                <span className="mono text-[9.5px] uppercase tracking-[0.08em] text-[#8a918b]">
                  {selectedNames.length} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConnectOpen(false)}
                    className="cursor-pointer rounded-[4px] border border-[var(--line-strong)] px-3 py-1.5 text-[11px] text-[#4c544f] hover:bg-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={connectSelected}
                    disabled={selectedNames.length === 0}
                    className="cursor-pointer rounded-[4px] bg-[#0c1210] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#0f5f4f] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Connect{selectedNames.length ? ` ${selectedNames.length}` : ""}
                  </button>
                </div>
              </div>
              <Link
                href="/integrations"
                onClick={() => setConnectOpen(false)}
                className="mono mb-4 inline-flex text-[9px] uppercase tracking-[0.1em] text-[#0f5f4f] hover:underline"
              >
                Review GitHub scopes →
              </Link>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
