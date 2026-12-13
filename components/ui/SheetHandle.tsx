"use client";
/** On phones, panels are bottom sheets; tapping the handle grows or shrinks them. */
export function SheetHandle() {
  return <button className="sheet-handle" aria-label="Expand or shrink" onClick={(e) => e.currentTarget.parentElement?.classList.toggle("tall")} />;
}
