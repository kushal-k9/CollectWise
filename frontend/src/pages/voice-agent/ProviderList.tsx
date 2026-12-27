import { Badge } from "@/components/ui/badge";
import type { ProviderInfo } from "@/types/api";

const STAGES: { key: keyof ProviderInfo; label: string }[] = [
  { key: "stt", label: "Speech to text" },
  { key: "llm", label: "Language model" },
  { key: "tts", label: "Voice" },
];

function isMock(provider: string): boolean {
  return provider.toLowerCase().startsWith("mock");
}

export function ProviderList({ providers }: { providers: ProviderInfo }) {
  const anyMock = STAGES.some((stage) => isMock(providers[stage.key]));

  return (
    <div>
      <h3 className="text-xs font-medium text-zinc-500">Providers for this call</h3>
      <dl className="mt-2 flex flex-col gap-1.5 text-[13px]">
        {STAGES.map((stage) => (
          <div key={stage.key} className="flex items-center justify-between gap-3">
            <dt className="text-zinc-600">{stage.label}</dt>
            <dd className="flex items-center gap-1.5 text-zinc-900">
              {isMock(providers[stage.key]) ? <Badge tone="warning">Mock</Badge> : providers[stage.key]}
            </dd>
          </div>
        ))}
      </dl>
      {anyMock ? (
        <p className="mt-2 text-xs text-zinc-500">
          Mock stages are placeholders. Add the provider settings to .env on the server to use the real service.
            </p>
      ) : null}
    </div>
  );
}
