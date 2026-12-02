import { coachUnreadForYou } from "@/server/messages";
import { getAccess } from "@/shared/access/server";
import { ProductShell } from "./product-shell";

export default async function TeamLayout({ children, params }: LayoutProps<"/t/[teamId]">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  // the top bar's message count: only for coaches who answer players' messages, and never a reason for the page to fail
  const unread = access.can("messages.reply") ? await coachUnreadForYou(access.team.id, { id: access.user.id, name: access.user.name, role: access.role }).catch(() => 0) : null;
  return (
    <ProductShell
      teamId={access.team.id}
      teamName={access.team.name}
      products={{ install: access.products.install, breakdown: access.products.breakdown, prospect: access.products.prospect }}
      print={{ install: access.can("playbook.print"), breakdown: access.can("scout.print"), prospect: true }}
      unread={unread}
    >
      {children}
    </ProductShell>
  );
}
