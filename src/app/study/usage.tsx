"use client";
/**
 * Counts the time a player page is actually in front of the player, and where:
 * it beats every 15 seconds while the tab is showing, and stops when the tab
 * is hidden or closed. Renders nothing.
 *
 * A page left open is not time spent. After two minutes with no touch, key,
 * scroll or playing video, beats are recorded as idle time instead, until the
 * player does something again.
 */
import { useEffect } from "react";
import { usageAction } from "./usage-action";

const BEAT = 15;
/** How long with no sign of the player before the page counts as idle. */
export const IDLE_AFTER_SECONDS = 120;
const SIGNS = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "wheel"] as const;

/** Pure: is the player idle, given when they last did something and whether a video is playing? */
export function isIdle(now: number, lastSign: number, videoPlaying: boolean): boolean {
  return !videoPlaying && now - lastSign >= IDLE_AFTER_SECONDS * 1000;
}

export function Usage({ kind, refId = "" }: { kind: string; refId?: string }) {
  useEffect(() => {
    const visit = crypto.randomUUID();
    let last = Date.now();
    let lastSign = Date.now();
    const sign = () => {
      lastSign = Date.now();
    };
    // watching a video is not idling, even with hands off the phone
    const watching = () => Array.from(document.querySelectorAll("video")).some((v) => !v.paused && !v.ended);
    // send the seconds since the last beat; a glance of under two seconds is not worth a row
    const beat = () => {
      const now = Date.now();
      const seconds = (now - last) / 1000;
      if (seconds < 2) return;
      last = now;
      void usageAction(visit, kind, refId, seconds, isIdle(now, lastSign, watching())).catch(() => undefined);
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") beat();
      else last = Date.now(); // time away is not time spent
    }, BEAT * 1000);
    const onHide = () => {
      if (document.visibilityState === "hidden") beat();
      else {
        last = Date.now();
        sign(); // coming back to the tab is a sign of the player
      }
    };
    document.addEventListener("visibilitychange", onHide);
    for (const s of SIGNS) window.addEventListener(s, sign, { passive: true, capture: true });
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      for (const s of SIGNS) window.removeEventListener(s, sign, { capture: true });
      beat();
    };
  }, [kind, refId]);
  return null;
}
