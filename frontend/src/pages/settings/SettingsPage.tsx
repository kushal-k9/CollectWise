import { useSearchParams } from "react-router-dom";

import { PageHeader } from "@/components/common/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentUser } from "@/hooks/useAuth";

import { AuditTab } from "./AuditTab";
import { CallingTab } from "./CallingTab";
import { OrganizationTab } from "./OrganizationTab";
import { TeamTab } from "./TeamTab";

const DEFAULT_TAB = "organization";

export function SettingsPage() {
  const { can } = useCurrentUser();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabs = [
    { value: "organization", label: "Organization", visible: true },
    { value: "calling", label: "Calling & compliance", visible: true },
    { value: "team", label: "Team", visible: can("manage_team") },
    { value: "audit", label: "Audit log", visible: can("view_audit_log") },
  ].filter((tab) => tab.visible);

  const requested = searchParams.get("tab");
  const active = tabs.some((tab) => tab.value === requested) && requested ? requested : DEFAULT_TAB;

  return (
    <>
      <PageHeader title="Settings" description="Organization details, calling rules and who has access." />
      <Tabs value={active} onValueChange={(value) => setSearchParams({ tab: value }, { replace: true })}>
        <TabsList>
          {tabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="organization">
          <OrganizationTab />
        </TabsContent>
        <TabsContent value="calling">
          <CallingTab />
        </TabsContent>
        {can("manage_team") ? (
          <TabsContent value="team">
            <TeamTab />
          </TabsContent>
        ) : null}
        {can("view_audit_log") ? (
          <TabsContent value="audit">
            <AuditTab />
          </TabsContent>
        ) : null}
      </Tabs>
    </>
  );
}
