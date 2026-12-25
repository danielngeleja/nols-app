/**
 * Runs again and again, but only while somebody can see the tab. A tab that was
 * hidden past its turn runs the moment it is opened, so nobody reads old numbers.
 * Not for sign-in checks, payments or alerts that must ring from a hidden tab.
 */
export function whileVisible(run: () => unknown, everyMs: number): () => void {
  let last = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = () => {
    clearTimeout(timer);
    if (document.hidden) return;
    timer = setTimeout(() => { last = Date.now(); plan(); void run(); }, Math.max(0, everyMs - (Date.now() - last)));
  };
  plan();
  document.addEventListener("visibilitychange", plan);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", plan);
  };
}
