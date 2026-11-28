/** One teaching picture or video, shown to a coach or a player of the team it belongs to. */
export function TeachMediaView({ id, kind, title, className = "" }: { id: string; kind: "image" | "video"; title: string; className?: string }) {
  const src = `/teach-media/${id}`;
  return kind === "video" ? (
    <video src={src} controls playsInline preload="metadata" aria-label={title} className={`block w-full rounded bg-black ${className}`} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- private to the team and served by our own route; the image optimizer can't fetch it
    <img src={src} alt={title} loading="lazy" className={`block w-full rounded ${className}`} />
  );
}
