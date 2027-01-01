import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "watsonx.ai";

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
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#0F62FE" />
      <path
        d="M5 7h2l3 10H8zM8 17l3-8.5h2l-3 8.5zM11 8.5h2l3 8.5h-2zM14 17l3-10h2l-3 10z"
        fill="#FFFFFF"
      />
    </svg>
  );
});

export default Icon;
