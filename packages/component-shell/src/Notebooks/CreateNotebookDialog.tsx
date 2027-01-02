import { FormDialog, FormInput } from "@ngriffin_uk/polychat-component-ui";
import { useCreateNotebook } from "@ngriffin_uk/polychat-library-react";
import { useState } from "react";

export function CreateNotebookDialog({
  onOpenChange,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  onCreated: (notebookId: string) => void;
}) {
  const [name, setName] = useState("");
  const create = useCreateNotebook();
  const trimmed = name.trim();

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="New notebook"
      description="Keep sources together, and every chat in the notebook will read from them."
      submitText="Create"
      isLoading={create.isPending}
      submitDisabled={!trimmed}
      onSubmit={async () => {
        const notebook = await create.mutateAsync({ name: trimmed, scope: { kind: "personal" } });

        onCreated(notebook.id);
      }}
    >
      <FormInput
        label="Name"
        value={name}
        maxLength={40}
        onChange={(event) => setName(event.target.value)}
        fullWidth
      />
    </FormDialog>
  );
}
