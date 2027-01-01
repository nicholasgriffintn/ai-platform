import { FormDialog, FormInput, FormTextarea } from "@ngriffin_uk/polychat-component-ui";
import { type NotebookActions, useMutationAction } from "@ngriffin_uk/polychat-library-react";
import { useState } from "react";

export function AddNoteDialog({
  open,
  onOpenChange,
  actions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: NotebookActions;
}) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const { attempt } = useMutationAction();

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add a note"
      submitText="Save note"
      isLoading={actions.addNote.isPending}
      submitDisabled={!content.trim()}
      onSubmit={async () => {
        await attempt("That note did not save", async () => {
          await actions.addNote.mutateAsync({ title: title.trim() || "Note", content });
          setTitle("");
          setContent("");
          onOpenChange(false);
        });
      }}
    >
      <div className="flex flex-col gap-4">
        <FormInput
          label="Title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          fullWidth
        />
        <FormTextarea
          label="Note"
          rows={8}
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
      </div>
    </FormDialog>
  );
}
