import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "Atomic Chat";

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
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#242424" />
      <path d="M11 7h2l4 10h-2.7L12 10.6 9.7 17H7zM9.3 13.2h5.4v2.2H9.3z" fill="#FFFFFF" />
    </svg>
  );
});

export default Icon;
