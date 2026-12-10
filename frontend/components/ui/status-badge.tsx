export type BadgeTone = "neutral" | "positive" | "pending" | "muted" | "danger";

const STATUS_TONES: Readonly<Record<string, BadgeTone>> = {
  lead: "neutral",
  active: "neutral",
  negotiation: "pending",
  provisional: "pending",
  closed: "positive",
  confirmed: "positive",
  received: "positive",
  lost: "muted",
  archived: "muted",
  superseded: "muted",
  correction: "danger",
};

function toLabel(status: string): string {
  const text = status.replace(/[_-]+/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type StatusBadgeProps = Readonly<{
  status: string;
  label?: string;
  tone?: BadgeTone;
}>;

export function StatusBadge({ status, label, tone }: StatusBadgeProps) {
  const resolvedTone = tone ?? STATUS_TONES[status] ?? "neutral";
  return (
    <span className={`status-badge badge-${resolvedTone}`}>
      {label ?? toLabel(status)}
    </span>
  );
}
