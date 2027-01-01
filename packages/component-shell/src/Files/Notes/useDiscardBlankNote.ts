import { useSourceMutations } from "@ngriffin_uk/polychat-library-react";
import type { Source } from "@ngriffin_uk/polychat-schemas";
import { useEffect, useEffectEvent, useRef } from "react";

import { isBlankNewNote } from "./note-text.js";

export function useDiscardBlankNote(source: Source | undefined) {
  const { deleteSource } = useSourceMutations();
  const textRef = useRef("");
  const discardIfBlank = useEffectEvent(() => {
    if (source && isBlankNewNote(source) && !textRef.current.trim()) {
      deleteSource.mutate(source.id);
    }
  });

  useEffect(() => () => discardIfBlank(), []);

  return (text: string) => {
    textRef.current = text;
  };
}
