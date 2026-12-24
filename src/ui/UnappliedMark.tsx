/** A red dot beside a field whose text has been changed but not applied, so is not what Play says. */
export function UnappliedMark() {
  return (
    <span className="unapplied">
      <span className="dot" aria-hidden="true" />
      Not applied yet
    </span>
  );
}
