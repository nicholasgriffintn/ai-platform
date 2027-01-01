import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "IO.NET";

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
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#0A0A0A" />
      <path
        d="M5.4 7h2v10h-2zM13.7 7a5 5 0 100 10 5 5 0 000-10zM13.7 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z"
        fill="#FFFFFF"
        fillRule="evenodd"
      />
    </svg>
  );
});

export default Icon;
