// True for a click on the backdrop, outside the dialog box. Keyboard clicks have no position.
export function tapOutside(e: MouseEvent): boolean {
  const box = e.currentTarget as HTMLDialogElement;
  if (e.target !== box) return false;
  const r = box.getBoundingClientRect();
  return (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  );
}
