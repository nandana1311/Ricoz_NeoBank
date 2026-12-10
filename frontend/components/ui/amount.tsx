import { formatInr, toPaise } from "@/lib/format.mjs";

type AmountProps = Readonly<{
  value: string | null | undefined;
  fallback?: string;
  emphasis?: boolean;
}>;

export function Amount({ value, fallback = "—", emphasis = false }: AmountProps) {
  const paise = toPaise(value);
  const className = [
    "amount",
    emphasis ? "amount-emphasis" : "",
    paise !== null && paise < BigInt(0) ? "amount-negative" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={className} data-value={value ?? undefined}>
      {formatInr(value, { fallback })}
    </span>
  );
}
