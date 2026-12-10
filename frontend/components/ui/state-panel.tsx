import type { ReactNode } from "react";

type StatePanelProps = Readonly<{
  variant: "loading" | "empty" | "error";
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}>;

export function StatePanel({ variant, title, description, action }: StatePanelProps) {
  const role = variant === "error" ? "alert" : variant === "loading" ? "status" : undefined;

  return (
    <div className={`state-panel state-panel-${variant}`} role={role} aria-busy={variant === "loading" || undefined}>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
