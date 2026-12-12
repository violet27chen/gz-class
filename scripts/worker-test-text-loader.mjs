import { readFile } from "node:fs/promises";

const styles = new URL("../ui/styles/", import.meta.url).href;

export async function load(url, context, nextLoad) {
  if (url.startsWith(styles) && url.endsWith(".css")) {
    const css = await readFile(new URL(url), "utf8");
    return { format: "module", source: "export default " + JSON.stringify(css) + ";", shortCircuit: true };
  }
  return nextLoad(url, context);
}
