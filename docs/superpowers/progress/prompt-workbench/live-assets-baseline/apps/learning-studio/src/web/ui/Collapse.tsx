import { useId, useState, type ReactNode } from "react";

/**
 * Accessible disclosure (collapsed by default). The body is only rendered while
 * expanded so long diagnostic lists never inflate the default page height.
 */
export function Collapse({
  summary,
  children,
  className
}: {
  summary: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();

  return (
    <div className={className === undefined ? "collapse" : `collapse ${className}`}>
      <button
        type="button"
        className="collapse-summary"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        {summary}
      </button>
      {open ? (
        <div className="collapse-body" id={bodyId}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
