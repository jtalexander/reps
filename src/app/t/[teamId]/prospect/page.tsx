import Link from "next/link";
import { getAccess } from "@/shared/access/server";
import { formatHeight } from "@/prospect/metrics";
import { consentValid, isPublic } from "@/prospect/publish";
import { getSettings, listProfiles } from "@/prospect/server/profiles";

export const metadata = { title: "Prospect" };

/** Every player on the roster with where their profile stands. */
export default async function ProspectHome({ params }: PageProps<"/t/[teamId]/prospect">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  // the frame around this page explains what the school is missing
  if (!access.products.prospect) return null;
  const [settings, rows] = await Promise.all([getSettings(teamId), listProfiles(teamId)]);
  const live = rows.filter((r) => r.profile && isPublic({ state: r.profile, consent: r.consent, publicOn: settings.publicOn, playerActive: true })).length;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">Players</h1>
        <p className="mt-1 max-w-prose text-sm text-muted">
          Each player has a profile for recruiters and a development plan the staff runs. Nothing about a player is public until a parent or guardian consents and a coach publishes it.
        </p>
        <p className="mt-2 text-sm">
          {settings.publicOn ? (
            <>
              Your public players page is <b className="text-ok">on</b> with {live} of {rows.length} {rows.length === 1 ? "profile" : "profiles"} published.{" "}
              <Link href={`/p/${settings.slug}`} className="underline" target="_blank">
                View it
              </Link>
            </>
          ) : (
            <>
              Your public players page is <b>off</b>.{" "}
              <Link href={`/t/${teamId}/prospect/settings`} className="underline">
                Set it up
              </Link>
            </>
          )}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="card p-4 text-sm text-muted">
          No players yet. Add them on the{" "}
          <Link href={`/t/${teamId}/roster`} className="underline">
            Roster
          </Link>
          .
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map(({ player, profile, consent }) => {
            const shown = profile ? isPublic({ state: profile, consent, publicOn: settings.publicOn, playerActive: true }) : false;
            return (
              <li key={player.id}>
                <Link href={`/t/${teamId}/prospect/${player.id}`} className="card flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-4 hover:border-ink">
                  <span className="min-w-0">
                    <span className="font-semibold">{profile?.displayName || player.name}</span>
                    {player.jersey && <span className="text-muted"> #{player.jersey}</span>}
                    <span className="block text-sm text-muted">{[player.positions.join(" / "), profile?.gradYear ? `Class of ${profile.gradYear}` : "", formatHeight(profile?.heightIn), profile?.weightLb ? `${profile.weightLb} lb` : ""].filter(Boolean).join(" · ") || "No details yet"}</span>
                  </span>
                  <span className="flex flex-wrap gap-2 text-xs">
                    <span className={`rounded px-2 py-1 ${consentValid(consent) ? "bg-ok-bg text-ok" : "bg-card-2 text-muted"}`}>{consentValid(consent) ? "Consent on file" : "No consent"}</span>
                    <span className={`rounded px-2 py-1 ${shown ? "bg-ok-bg text-ok" : "bg-card-2 text-muted"}`}>{shown ? "Public" : profile?.published ? "Published, page off" : "Not public"}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
