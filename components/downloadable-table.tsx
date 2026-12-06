"use client";

import { useId, useRef, type ComponentProps } from "react";
import { tableCsvFilename } from "@/src/domain/projection/filenames";

/** Serialize only rendered cells, never the underlying plan or element attributes. */
export function tableCsv(table: HTMLTableElement): string {
  const visible = (element: HTMLElement) => element.checkVisibility({ visibilityProperty: true });
  return Array.from(table.rows)
    .filter(row => !row.hasAttribute("data-empty-row") && visible(row))
    .map(row => Array.from(row.cells).filter(visible))
    .filter(cells => cells.length > 0)
    .map(cells => cells
      .map(cell => `"${cell.innerText.trim().replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
}

export function DownloadableTable({ name, filename, children, ...props }: ComponentProps<"table"> & {
  name: string;
  filename: string;
}) {
  const generatedId = useId();
  const ref = useRef<HTMLTableElement>(null);
  const id = props.id ?? generatedId;
  function download() {
    if (!ref.current) return;
    const url = URL.createObjectURL(new Blob([tableCsv(ref.current)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = tableCsvFilename(filename, new Date().toISOString());
    anchor.click();
    // Let the browser consume the object URL before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return <>
    <div className="table-download no-print">
      <button type="button" className="button secondary" aria-controls={id}
        aria-label={`Download table CSV: ${name}`} onClick={download}>Download table CSV</button>
    </div>
    <table {...props} id={id} ref={ref}>{children}</table>
  </>;
}
