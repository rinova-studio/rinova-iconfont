export type UnsavedGuardRunner = (action: () => void) => void;

let activeRunner: UnsavedGuardRunner | null = null;

export function registerUnsavedGuard(runner: UnsavedGuardRunner): () => void {
  activeRunner = runner;
  return () => {
    if (activeRunner === runner) {
      activeRunner = null;
    }
  };
}

export function runWithGlobalUnsavedGuard(action: () => void): void {
  if (activeRunner) {
    activeRunner(action);
    return;
  }
  action();
}
