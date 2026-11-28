import { getAccess } from "@/shared/access/server";
import { ProductShell } from "./product-shell";

export default async function TeamLayout({ children, params }: LayoutProps<"/t/[teamId]">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  return (
    <ProductShell
      teamId={access.team.id}
      teamName={access.team.name}
      products={{ install: access.products.install, breakdown: access.products.breakdown, prospect: access.products.prospect }}
      print={{ install: access.can("playbook.print"), breakdown: access.can("scout.print"), prospect: true }}
    >
      {children}
    </ProductShell>
  );
}
