import { MemoizedMarkdown } from "@ngriffin_uk/polychat-component-content";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

interface ReasoningSectionProps {
  reasoning: {
    content: string;
    collapsed: boolean;
  };
}

export const ReasoningSection = ({ reasoning }: ReasoningSectionProps) => {
  const [collapsed, setCollapsed] = useState(reasoning.collapsed);
  const [previousCollapsed, setPreviousCollapsed] = useState(reasoning.collapsed);

  const content = reasoning.content;

  if (previousCollapsed !== reasoning.collapsed) {
    setPreviousCollapsed(reasoning.collapsed);
    setCollapsed(reasoning.collapsed);
  }

  if (!content || content.trim() === "") {
    return null;
  }

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => {
          setCollapsed(!collapsed);
        }}
        className="flex cursor-pointer items-center text-xs text-muted-foreground hover:text-foreground"
        aria-label="Toggle reasoning"
        aria-expanded={!collapsed}
      >
        <span>Reasoning</span>
        {!collapsed ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {!collapsed && (
        <div>
          <MemoizedMarkdown className="prose-xs prose mt-1 text-xs text-muted-foreground prose-zinc dark:prose-invert">
            {content}
          </MemoizedMarkdown>
        </div>
      )}
    </div>
  );
};
