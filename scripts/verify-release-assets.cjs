"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

function verifyAssets(directory, remote) {
  assert.ok(Array.isArray(remote), "GitHub returned an invalid asset list");
  const checksumName = "SHA256SUMS.txt";
  const entries = new Map();
  const manifest = fs.readFileSync(path.join(directory, checksumName));
  for (const line of manifest.toString("utf8").trim().split(/\r?\n/)) {
    const match = line.match(/^([a-f0-9]{64}) [ *](guangzhi-schedule-v[0-9A-Za-z.-]+)$/);
    assert.ok(match, "Malformed checksum entry: " + line);
    const [, sha, name] = match;
    assert.ok(!entries.has(name), "Duplicate checksum entry: " + name);
    entries.set(name, sha);
  }
  assert.equal(entries.size, 17, "Unexpected number of installer checksums");
  entries.set(checksumName, crypto.createHash("sha256").update(manifest).digest("hex"));
  assert.equal(remote.length, entries.size, "Unexpected number of GitHub Release assets");
  for (const asset of remote) {
    assert.ok(entries.has(asset.name), "Unexpected or duplicate GitHub asset: " + asset.name);
    assert.equal(asset.state, "uploaded", "GitHub asset not fully uploaded: " + asset.name);
    const disk = fs.statSync(path.join(directory, asset.name));
    assert.ok(disk.isFile() && disk.size > 0, "Local asset missing or empty: " + asset.name);
    assert.equal(asset.size, disk.size, "GitHub asset size mismatch: " + asset.name);
    assert.equal(asset.digest, "sha256:" + entries.get(asset.name), "GitHub SHA-256 mismatch: " + asset.name);
    entries.delete(asset.name);
  }
  assert.equal(entries.size, 0, "Missing GitHub Release assets");
  return remote.length;
}

if (require.main === module) {
  const [directory, remoteJson] = process.argv.slice(2);
  if (!directory || !remoteJson) throw new Error("Usage: verify-release-assets.cjs <directory> <GitHub-assets.json>");
  const count = verifyAssets(directory, JSON.parse(fs.readFileSync(remoteJson, "utf8")));
  console.log("GitHub verified: " + count + " uploaded assets match local sizes and SHA-256 digests.");
}
module.exports = { verifyAssets };
