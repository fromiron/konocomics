import type { ComponentProps } from "react";

import { Button as PrimitiveButton, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ButtonProps = ComponentProps<typeof PrimitiveButton> & {
  busy?: boolean;
};

export function buttonClassName({
  className,
  variant = "default",
}: Readonly<{ className?: string; variant?: ButtonProps["variant"] }> = {}) {
  return cn(
    buttonVariants({ variant }),
    "touch-target interactive-press min-h-[var(--control-min-size)] min-w-[var(--control-min-size)] rounded-[var(--radius-control)] transition-[opacity,transform] duration-[var(--motion-duration-feedback)] ease-[var(--motion-ease-direct)] focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent active:not-aria-[haspopup]:translate-y-0 active:scale-[0.97] active:duration-[var(--motion-duration-press)] motion-reduce:active:scale-100",
    // Outline buttons are filled, not outlined: panels and controls carry no hairlines.
    variant === "outline" && "border-transparent bg-surface-2",
    "focus-visible:border-transparent",
    variant === "default" &&
      "active:bg-accent-active [@media(hover:hover)_and_(pointer:fine)]:hover:bg-accent-hover",
    // A tinted danger surface with a lighter danger label: 4.5:1 at rest and on hover (audit [11]).
    variant === "destructive" &&
      "bg-surface-danger-soft text-danger-ink hover:bg-surface-danger-hover active:bg-surface-danger-hover",
    (variant === "outline" || variant === "ghost") &&
      "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface-3",
    "aria-pressed:hover:bg-accent-hover aria-pressed:hover:text-on-accent aria-pressed:active:bg-accent-active [@media(hover:hover)_and_(pointer:fine)]:aria-pressed:hover:bg-accent-hover",
    className,
  );
}

/**
 * A disabled or busy button stays focusable (`aria-disabled`): a button that disables itself while
 * its own action runs keeps the keyboard focus instead of dropping it to the page (03 §0).
 */
export function Button({
  "aria-busy": ariaBusy,
  busy = false,
  className,
  disabled,
  focusableWhenDisabled = true,
  variant = "default",
  ...props
}: ButtonProps) {
  return (
    <PrimitiveButton
      aria-busy={busy || ariaBusy || undefined}
      focusableWhenDisabled={focusableWhenDisabled}
      className={
        typeof className === "function"
          ? (state) => buttonClassName({ className: className(state), variant })
          : buttonClassName({ className, variant })
      }
      disabled={disabled || busy}
      variant={variant}
      {...props}
    />
  );
}
