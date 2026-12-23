"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

// A warm server responds before this, so the notice only shows on a cold start.
const SHOW_AFTER_MS = 1500;

/** Mount only while the initial API requests are pending. */
export function ServerWakeNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" className="shrink-0">
      {visible && (
        <div className="flex items-center justify-center gap-2 px-4 py-2 border-b border-amber-400/15 bg-amber-400/5 animate-fade-in">
          <Loader2
            size={12}
            aria-hidden="true"
            className="shrink-0 text-amber-400 animate-spin"
          />
          <p className="font-sans text-xs text-amber-100/80">
            Waking up the server, this can take up to a minute
          </p>
        </div>
      )}
    </div>
  );
}
