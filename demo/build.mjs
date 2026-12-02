import { cp, mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";
import sveltePlugin from "esbuild-svelte";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets/ds", { recursive: true });
await cp("assets/ds", "dist/assets/ds", { recursive: true });
await cp("src/site.css", "dist/assets/site.css");
await cp("src/looks", "dist/assets/looks", { recursive: true });
await cp("src/index.html", "dist/index.html");
await cp("src/react.html", "dist/react/index.html");
await cp("src/vue.html", "dist/vue/index.html");
await cp("src/svelte.html", "dist/svelte/index.html");

for (const entry of ["vanilla.ts", "react.tsx", "vue.ts", "svelte.ts"]) {
  await build({
    entryPoints: [`src/${entry}`],
    bundle: true,
    format: "esm",
    target: "es2022",
    outfile: `dist/assets/${entry.replace(/\.[^.]+$/, ".js")}`,
    sourcemap: true,
    plugins: [sveltePlugin()]
  });
}
