"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { reportWebError } from "@/lib/events";

/**
 * Shown when a page fails to draw. Without it the whole site goes blank; with
 * it the person can try again, and the admin sees the crash in the activity
 * log (Errors tab) instead of hearing about it by phone.
 */
export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportWebError(error, "render");
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md items-center px-4">
      <Card className="flex w-full flex-col items-center gap-4 p-8 text-center">
        <AlertTriangle size={36} className="text-amber-300" />
        <h1 className="text-lg font-bold text-mist">Something went wrong</h1>
        <p className="text-sm text-mist/60">
          This page could not be shown. Try again, and if it keeps happening, reload the page.
        </p>
        <Button onClick={reset}>
          <RotateCcw size={14} /> Try again
        </Button>
      </Card>
    </div>
  );
}
