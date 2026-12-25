import esbuild from "esbuild";
import fs from "fs";
import path from "path";

const prod = process.argv[2] === "production";
const vaultPluginDir = "/Users/apple/Library/Mobile Documents/iCloud~md~obsidian/Documents/Notes/.obsidian/plugins/vault-xmind";

function deployArtifacts() {
  fs.mkdirSync(vaultPluginDir, { recursive: true });
  for (const file of ["main.js", "manifest.json", "styles.css"]) {
    const src = path.resolve(file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(vaultPluginDir, file));
    }
  }
  console.log(`[vault-xmind] 已部署构建产物到: ${vaultPluginDir}`);
}

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr"
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  plugins: [
    {
      name: "deploy-to-vault",
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length === 0) {
            deployArtifacts();
          }
        });
      }
    }
  ]
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
