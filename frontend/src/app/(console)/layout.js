import { Suspense } from "react";
import ConsoleShell from "../../components/console/ConsoleShell";

// ConsoleShell reads the current path at runtime. The boundary lets the build prerender this layout.
export default function ConsoleLayout({ children }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--paper)]" aria-busy="true" />}>
      <ConsoleShell>{children}</ConsoleShell>
    </Suspense>
  );
}
