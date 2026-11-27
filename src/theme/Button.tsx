import type { ButtonHTMLAttributes } from "react";

import cn from "../utils/classnames";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "primary" | "icon";
}

export default function Button({ variant = "default", className, type = "button", ...props }: ButtonProps) {
  return <button {...props} type={type} className={cn("button", `button-${variant}`, className)} />;
}
