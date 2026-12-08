import fs from "node:fs";
import path from "node:path";

const target = path.resolve(process.cwd(), "lib/dev/test-providers.local.json");
if (fs.existsSync(target)) {
  process.exit(0);
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(
  target,
  `${JSON.stringify({ autoExecuteTools: false, mcp: [], ai: [] }, null, 2)}\n`,
  "utf8",
);
console.log("Created empty lib/dev/test-providers.local.json (local test config only).");
