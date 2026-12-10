type PaginationProps = Readonly<{
  page: number;
  hasNextPage: boolean;
  totalPages?: number;
  disabled?: boolean;
  label?: string;
  onPageChange: (page: number) => void;
}>;

export function Pagination({
  page,
  hasNextPage,
  totalPages,
  disabled = false,
  label = "Pagination",
  onPageChange,
}: PaginationProps) {
  return (
    <nav className="pagination" aria-label={label}>
      <button
        type="button"
        className="button button-secondary"
        disabled={disabled || page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        Previous
      </button>
      <span aria-live="polite">
        Page {page}
        {totalPages ? ` of ${totalPages}` : ""}
      </span>
      <button
        type="button"
        className="button button-secondary"
        disabled={disabled || !hasNextPage}
        onClick={() => onPageChange(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
