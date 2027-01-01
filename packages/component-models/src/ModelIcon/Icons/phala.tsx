import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "Phala";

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
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#CDFA50" />
      <path
        d="M7.5 7h2.4v10h-2.4zM7.5 7h6.9v2.4h-6.9zM7.5 10.8h6.9v2.4h-6.9zM12 7h2.4v6.2H12z"
        fill="#1E2119"
      />
    </svg>
  );
});

export default Icon;
