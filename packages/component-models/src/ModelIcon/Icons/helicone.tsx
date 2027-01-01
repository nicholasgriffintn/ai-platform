import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "Helicone";

const Icon: IconType = memo(({ size = "1em", style, ...rest }) => {
  return (
    <svg
      height={size}
      style={{ flex: "none", lineHeight: 1, ...style }}
      viewBox="0 0 24 24"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      {...rest}
    >
      <title>{TITLE}</title>
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#0CA5EA" />
      <path d="M7.5 7h2.4v10h-2.4zM14.1 7h2.4v10h-2.4zM9.9 10.8h4.2v2.4H9.9z" fill="#FFFFFF" />
    </svg>
  );
});

export default Icon;
