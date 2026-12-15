import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "default"
    | "destructive"
    | "outline"
    | "secondary"
    | "ghost"
    | "link";
  size?: "default" | "sm" | "lg" | "icon";
}

const variantClasses: Record<NonNullable<ButtonProps["variant"]>, string> = {
  default:
    "bg-[#FF6A00] text-white border border-[#FF6A00] hover:bg-[#E85D00]",
  destructive:
    "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEE2E2]",
  outline:
    "border border-[#E5E5E5] bg-white text-[#171717] hover:border-[#FF6A00] hover:text-[#FF6A00]",
  secondary:
    "bg-[#F4F4F5] text-[#171717] border border-[#E5E5E5] hover:bg-[#E5E5E5]",
  ghost: "bg-transparent text-[#525252] hover:bg-[#F4F4F5] hover:text-[#050505]",
  link: "bg-transparent text-[#FF6A00] underline-offset-4 hover:underline",
};

const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
  default: "h-9 px-4 py-2 text-xs rounded-xl",
  sm: "h-8 px-3 text-xs rounded-lg",
  lg: "h-10 px-6 text-sm rounded-xl",
  icon: "h-9 w-9 p-0 rounded-xl",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]/40 disabled:pointer-events-none disabled:opacity-50 cursor-pointer whitespace-nowrap",
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";
