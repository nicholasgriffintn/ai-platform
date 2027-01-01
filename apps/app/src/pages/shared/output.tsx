import {
  PageShell,
  readSharedSiteProject,
  SharedOutputViewer,
  SharedSite,
} from "@ngriffin_uk/polychat-component-shell";
import { ButtonLink, LoadingSpinner, PageStatus } from "@ngriffin_uk/polychat-component-ui";
import { API_BASE_URL } from "@ngriffin_uk/polychat-library-client";
import { useSharedOutput } from "@ngriffin_uk/polychat-library-react";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-core";
import { useParams } from "react-router";

export function meta() {
  return [
    { title: "Shared output - Polychat" },
    { name: "description", content: "An output shared from Polychat" },
  ];
}

export default function SharedOutputPage() {
  const { token } = useParams<{ token: string }>();
  const { data: output, error } = useSharedOutput(token);
  const displayError = token
    ? error && getErrorMessage(error, "This output is unavailable")
    : "Invalid share link";

  if (displayError) {
    return (
      <PageShell title="Shared output unavailable" displayNavBar={false}>
        <PageStatus message={displayError}>
          <ButtonLink variant="outline" href="/">
            Return home
          </ButtonLink>
        </PageStatus>
      </PageShell>
    );
  }

  if (!output || !token) {
    return (
      <PageShell title="Shared output" displayNavBar={false}>
        <LoadingSpinner message="Loading shared output..." className="py-16" />
      </PageShell>
    );
  }

  const sharedSite = readSharedSiteProject(output, token);

  if (sharedSite) {
    return (
      <PageShell title={output.title} displayNavBar={false}>
        <SharedSite project={sharedSite} />
      </PageShell>
    );
  }

  return (
    <PageShell title={output.title} displayNavBar={false} className="max-w-6xl">
      <SharedOutputViewer
        output={output}
        fileUrl={
          output.file
            ? `${API_BASE_URL}/outputs/shared/${encodeURIComponent(token)}/content`
            : undefined
        }
      />
    </PageShell>
  );
}
