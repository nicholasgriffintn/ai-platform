import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@ngriffin_uk/polychat-component-ui";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

const CLOSE_DELAY_MS = 120;

export function DiscoverHoverDetails({
  trigger,
  opensOnClick = true,
  label,
  children,
}: {
  trigger: ReactNode;
  opensOnClick?: boolean;
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const Target = opensOnClick ? PopoverTrigger : PopoverAnchor;
  const hover = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        clearTimeout(closing.current);
        setOpen(true);
      }
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        closing.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
      }
    },
  };

  useEffect(() => () => clearTimeout(closing.current), []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Target asChild {...hover}>
        {trigger}
      </Target>
      <PopoverContent
        align="start"
        aria-label={label}
        className="w-80 text-sm leading-snug"
        onOpenAutoFocus={(event) => event.preventDefault()}
        {...hover}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
