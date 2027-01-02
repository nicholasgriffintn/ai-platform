import type { DiscoverSettings } from "@ngriffin_uk/polychat-schemas";
import { DAY_MS } from "@ngriffin_uk/polychat-utility-core";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";

import { DiscoverHoverDetails } from "../DiscoverHoverDetails.js";

type DiscoverSource = DiscoverSettings["sources"][number];

export function listDiscoverFailingSources(
  sources: readonly DiscoverSource[],
  now: number,
): DiscoverSource[] {
  return sources.filter(
    (source) =>
      source.connected &&
      source.used &&
      source.lastError &&
      (!source.lastReadAt || now - Date.parse(source.lastReadAt) > DAY_MS),
  );
}

export function DiscoverSourceNotice({
  sources,
}: {
  sources: DiscoverSettings["sources"] | undefined;
}) {
  const [now] = useState(Date.now);
  const failing = listDiscoverFailingSources(sources ?? [], now);

  if (failing.length === 0) {
    return null;
  }

  const label =
    failing.length === 1
      ? "1 source could not be read"
      : `${failing.length} sources could not be read`;

  return (
    <DiscoverHoverDetails
      label={label}
      trigger={
        <button
          type="button"
          aria-label={label}
          className="flex size-7 items-center justify-center self-start rounded-full text-muted-foreground hover:bg-selection hover:text-foreground"
        >
          <TriangleAlert size={16} aria-hidden />
        </button>
      }
    >
      <ul className="flex flex-col gap-2 text-muted-foreground">
        {failing.map((source) => (
          <li key={source.providerId}>
            <span className="font-medium text-foreground">{source.name}: </span>
            {source.lastError}
          </li>
        ))}
      </ul>
    </DiscoverHoverDetails>
  );
}
