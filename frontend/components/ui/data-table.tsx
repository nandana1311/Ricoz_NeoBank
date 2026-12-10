import type { ReactNode } from "react";
import { StatePanel } from "@/components/ui/state-panel";

export type DataTableColumn<Row> = Readonly<{
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  align?: "start" | "end";
}>;

type DataTableProps<Row> = Readonly<{
  caption: string;
  columns: ReadonlyArray<DataTableColumn<Row>>;
  rows: ReadonlyArray<Row>;
  rowKey: (row: Row) => string;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  emptyAction?: ReactNode;
}>;

export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  emptyTitle = "Nothing to show yet",
  emptyDescription,
  emptyAction,
}: DataTableProps<Row>) {
  if (rows.length === 0) {
    return <StatePanel variant="empty" title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }

  return (
    <div className="data-table-scroll" role="region" aria-label={caption} tabIndex={0}>
      <table className="data-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={column.align === "end" ? "align-end" : undefined}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td key={column.key} className={column.align === "end" ? "align-end" : undefined}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
