"use client";
/**
 * Counts the time a player page is actually in front of the player: it beats
 * every 15 seconds while the tab is showing, and stops when the tab is hidden
 * or closed. Renders nothing.
 */
import { useEffect } from "react";
import { usageAction } from "./usage-action";

const BEAT = 15;

export function Usage({ kind, refId = "" }: { kind: string; refId?: string }) {
  useEffect(() => {
    const visit = crypto.randomUUID();
    let last = Date.now();
    // send the seconds since the last beat; a glance of under two seconds is not worth a row
    const beat = () => {
      const now = Date.now();
      const seconds = (now - last) / 1000;
      if (seconds < 2) return;
      last = now;
      void usageAction(visit, kind, refId, seconds).catch(() => undefined);
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") beat();
      else last = Date.now(); // time away is not time spent
    }, BEAT * 1000);
    const onHide = () => {
      if (document.visibilityState === "hidden") beat();
      else last = Date.now();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      beat();
    };
  }, [kind, refId]);
  return null;
}
