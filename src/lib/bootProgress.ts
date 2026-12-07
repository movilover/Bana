/**
 * Tells the boot screen in index.html which real loading milestone the app has reached.
 *  mounted -> React is running   auth -> sign-in state known   ready -> the first page has rendered
 * Safe everywhere: if the boot screen is gone (or in tests) these calls do nothing.
 */
export type BootStage = 'mounted' | 'auth' | 'ready';

interface BootApi {
  stage: (name: BootStage) => void;
}

export function bootStage(name: BootStage): void {
  try {
    (window as unknown as { __banaBoot?: BootApi }).__banaBoot?.stage(name);
  } catch {
    /* never let a loading indicator break the app */
  }
}
