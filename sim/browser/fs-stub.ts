// sim/play.ts only reads a file when SIM_LISTS is set, which never happens in a browser (see sim/browser.mjs).
export function readFileSync(): never {
  throw new Error("No file system in the browser");
}
