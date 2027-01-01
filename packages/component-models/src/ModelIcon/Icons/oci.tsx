import { memo } from "react";

import type { IconType } from "../icon-type";

const TITLE = "OCI Generative AI";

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
      <path d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5z" fill="#E55844" />
      <path
        d="M12 6.6a5.4 5.4 0 100 10.8 5.4 5.4 0 000-10.8zM12 9a3 3 0 100 6 3 3 0 000-6z"
        fill="#FFFFFF"
        fillRule="evenodd"
      />
    </svg>
  );
});

export default Icon;
