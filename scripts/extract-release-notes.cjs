"use strict";

const fs = require("node:fs");
const path = require("node:path");

const tag = String(process.argv[2] || process.env.TAG || "").trim();
const repo = String(process.argv[3] || process.env.REPO || "").trim();
const outPath = String(process.argv[4] || "").trim();

const changelogPath = path.join(process.cwd(), "CHANGELOG.md");
const raw = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, "utf8") : "";
const lines = raw.split(/\r?\n/);

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

let body = "";
if (tag) {
  const headingRe = new RegExp(`^##\\s+${escapeRegex(tag)}(?:\\s|$)`);
  const start = lines.findIndex((l) => headingRe.test(l.trim()));
  if (start >= 0) {
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (/^##\s+/.test(lines[i])) {
        end = i;
        break;
      }
    }
    body = lines.slice(start + 1, end).join("\n").trim();
    let prevTag = "";
    for (let i = end; i < lines.length; i++) {
      const m = lines[i].match(/^##\s+(v[^\s]+)/);
      if (m) {
        prevTag = m[1];
        break;
      }
    }
    if (prevTag && repo) {
      body += `\n\n---\n**完整变更对比**：https://github.com/${repo}/compare/${prevTag}...${tag}`;
    }
  }
}

if (body) {
  if (outPath) {
    fs.writeFileSync(outPath, body + "\n", "utf8");
  } else {
    process.stdout.write(body + "\n");
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "has_notes=true\n");
  }
} else if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, "has_notes=false\n");
}
