import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "SiliconFlow";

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
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#6E29F6" />
      <path
        d="M4.5 6h6.5v2h-6.5zM4.5 11h6.5v2h-6.5zM4.5 16h6.5v2h-6.5zM4.5 6h2v7h-2zM9 11h2v7h-2zM13 6h2v12h-2zM13 6h6.5v2h-6.5zM13 11h5.5v2h-5.5z"
        fill="#FFFFFF"
      />
    </svg>
  );
});

export default Icon;
