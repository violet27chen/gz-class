"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// Local encrypted storage backed by Electron safeStorage (Windows DPAPI CurrentUser).
class SecureStore {
  constructor(folder, safeStorage) {
    this.folder = folder;
    this.safeStorage = safeStorage;
    fs.mkdirSync(folder, { recursive: true });
  }

  filePath(name) {
    return path.join(this.folder, name);
  }

  writeJson(name, value) {
    const raw = JSON.stringify(value);
    let payload;
    if (this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
      payload = Buffer.concat([Buffer.from("DPAPI1:"), this.safeStorage.encryptString(raw)]);
    } else {
      throw new Error("本机系统安全加密不可用，已拒绝明文保存敏感数据。");
    }
    const dest = this.filePath(name);
    const tmp = dest + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
    try {
      fs.writeFileSync(tmp, payload);
      fs.renameSync(tmp, dest);
    } finally {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
    }
  }

  readJson(name) {
    const dest = this.filePath(name);
    if (!fs.existsSync(dest)) return null;
    try {
      const buf = fs.readFileSync(dest);
      const prefix = Buffer.from("DPAPI1:");
      if (buf.length > prefix.length && buf.subarray(0, prefix.length).equals(prefix)) {
        if (!this.safeStorage || !this.safeStorage.isEncryptionAvailable()) return null;
        const text = this.safeStorage.decryptString(buf.subarray(prefix.length));
        return JSON.parse(text);
      }
      return null;
    } catch {
      return null;
    }
  }

  remove(name) {
    const dest = this.filePath(name);
    try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch {}
  }
}

module.exports = { SecureStore };
