import { cn } from "@/lib/utils";

/** Hexágono da logo, deitado, como na marca. */
export const HEX_CLIP = "polygon(25% 4%, 75% 4%, 100% 50%, 75% 96%, 25% 96%, 0 50%)";

export function initialsOf(name?: string | null) {
  if (!name) return "?";
  return name
    .split(" ")
    .filter(Boolean)
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function HexAvatar({ name, className }: { name?: string | null; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ clipPath: HEX_CLIP }}
      className={cn(
        "inline-flex h-8 w-9 shrink-0 items-center justify-center bg-primary/12 text-2xs font-semibold text-primary",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
