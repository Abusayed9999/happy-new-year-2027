// Bundles code, fonts and the Blender model into one index.html that opens with a double-click.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

// The site's public address, used by the Copy link buttons. Leave empty to use wherever the page is open.
const SITE = "https://abusayed9999.github.io/happy-new-year-2027/";

const js = await build({
  entryPoints: ["src/main.js"], bundle: true, minify: true, format: "iife", write: false,
  target: "es2022", define: { SITE: JSON.stringify(SITE) }, loader: { ".glb": "binary", ".webp": "dataurl", ".png": "dataurl" }, legalComments: "none",
});
const font = (family, file, weight, range) =>
  `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync("node_modules/" + file).toString("base64")}) format("woff2");${range ? `unicode-range:${range};` : ""}}`;
const ext = "U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF";
const fonts = [
  font("Bagel Fat One", "@fontsource/bagel-fat-one/files/bagel-fat-one-latin-400-normal.woff2", 400),
  font("Bagel Fat One", "@fontsource/bagel-fat-one/files/bagel-fat-one-latin-ext-400-normal.woff2", 400, ext),
  font("Onest Variable", "@fontsource-variable/onest/files/onest-latin-wght-normal.woff2", "100 900"),
].join("\n");
const code = js.outputFiles[0].text.replaceAll("</script", "<\\/script");
const html = readFileSync("src/index.html", "utf8").replace("/*FONTS*/", () => fonts).replace("/*APP*/", () => code);
writeFileSync("index.html", html);
console.log(`index.html ${(html.length / 1048576).toFixed(2)} MB`);
