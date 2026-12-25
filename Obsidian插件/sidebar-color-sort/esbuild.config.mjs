import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);

// 优先加载本目录 node_modules，若不存在则复用同级 .vault-xmind-dev 的依赖，方便离线构建
function loadEsbuild() {
  try {
    return require("esbuild");
  } catch {
    return require(path.resolve("..", ".vault-xmind-dev", "node_modules", "esbuild"));
  }
}

const esbuild = loadEsbuild();
const prod = process.argv.includes("production");
const shouldDeploy = process.argv.includes("--deploy");
const vaultPluginDir =
  "/Users/apple/Library/Mobile Documents/iCloud~md~obsidian/Documents/Notes/.obsidian/plugins/sidebar-color-sort";

function deployArtifacts() {
  if (!shouldDeploy) return;
  fs.mkdirSync(vaultPluginDir, { recursive: true });
  for (const file of ["main.js", "manifest.json", "styles.css"]) {
    const src = path.resolve(file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(vaultPluginDir, file));
    }
  }
  console.log(`[sidebar-color-sort] 已部署构建产物到: ${vaultPluginDir}`);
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
