// Bundles code, fonts and the Blender renders into one index.html that opens with a double-click.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

const js = await build({
  entryPoints: ["src/main.js"], bundle: true, minify: true, format: "iife", write: false,
  target: "es2022", loader: { ".webp": "dataurl" }, legalComments: "none",
});
const font = (family, file, weight, range) =>
  `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync("node_modules/" + file).toString("base64")}) format("woff2");${range ? `unicode-range:${range};` : ""}}`;
const ext = "U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF";
const fonts = [
  font("Dela Gothic One", "@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2", 400),
  font("Dela Gothic One", "@fontsource/dela-gothic-one/files/dela-gothic-one-latin-ext-400-normal.woff2", 400, ext),
  font("Familjen Grotesk Variable", "@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2", "400 700"),
].join("\n");
const code = js.outputFiles[0].text.replaceAll("</script", "<\\/script");
const html = readFileSync("src/index.html", "utf8").replace("/*FONTS*/", () => fonts).replace("/*APP*/", () => code);
writeFileSync("index.html", html);
console.log(`index.html ${(html.length / 1048576).toFixed(2)} MB`);
