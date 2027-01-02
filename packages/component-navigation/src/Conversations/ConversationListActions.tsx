import { OptionsMenu, OptionsMenuAction } from "@ngriffin_uk/polychat-component-ui";
import type { ConversationArchiveFilter } from "@ngriffin_uk/polychat-schemas";
import { Archive, ArchiveRestore, MoreVertical, NotebookTabs } from "lucide-react";

export interface ConversationListActionsProps {
  archiveFilter: ConversationArchiveFilter;
  hasConversations: boolean;
  isBusy?: boolean;
  onCreateNotebook: () => void;
  onArchiveAll: () => void;
  onRestoreAll: () => void;
}

export function ConversationListActions({
  archiveFilter,
  hasConversations,
  isBusy = false,
  onCreateNotebook,
  onArchiveAll,
  onRestoreAll,
}: ConversationListActionsProps) {
  const isRestoring = archiveFilter === "archived";
  const isMixed = archiveFilter === "all";
  const isDisabled = isBusy || isMixed || !hasConversations;

  return (
    <OptionsMenu
      align="end"
      trigger={
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
          aria-label="Conversation list actions"
          title="Conversation list actions"
        >
          <MoreVertical size={15} />
        </button>
      }
    >
      <OptionsMenuAction onSelect={onCreateNotebook}>
        <NotebookTabs size={13} className="mr-2 shrink-0" aria-hidden="true" />
        New notebook
      </OptionsMenuAction>
      <OptionsMenuAction disabled={isDisabled} onSelect={isRestoring ? onRestoreAll : onArchiveAll}>
        {isRestoring ? (
          <ArchiveRestore size={13} className="mr-2 shrink-0" aria-hidden="true" />
        ) : (
          <Archive size={13} className="mr-2 shrink-0" aria-hidden="true" />
        )}
        {isRestoring ? "Restore all" : "Archive all"}
      </OptionsMenuAction>
      {isMixed && (
        <p className="px-2 py-1.5 text-muted-foreground">
          Filter by status to archive or restore in bulk.
        </p>
      )}
    </OptionsMenu>
  );
}
