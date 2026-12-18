// Addresses of the online services, read from the environment (KAONA_API, KAONA_SITE,
// KAONA_BUG_RELAY, KAONA_UPDATE_HOSTS, KAONA_SHARE_URL) or from electron/services.local.json, which the build writes
// from the local environment file (scripts/write-services-config.mjs). Nothing has a default:
// a missing value switches the matching feature off.

const fs = require("node:fs");
const path = require("node:path");

const LOCAL_FILE = path.join(__dirname, "services.local.json");
const KEYS = ["KAONA_API", "KAONA_SITE", "KAONA_BUG_RELAY", "KAONA_UPDATE_HOSTS", "KAONA_SHARE_URL"];

function readLocalFile(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

/** An https address (http only on this computer), without the final slash; "" when unusable. */
function cleanUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return "";
    if (u.username || u.password) return "";
    return raw.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/** Host suffixes (comma separated), lowercase, letters digits dots and dashes only. */
function cleanHosts(value) {
  return String(value || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && h.includes("."));
}

function loadServices({ env = process.env, file = LOCAL_FILE } = {}) {
  const local = readLocalFile(file);
  const pick = (key) => (env[key] !== undefined && env[key] !== "" ? env[key] : local[key]);
  const site = cleanUrl(pick("KAONA_SITE"));
  return {
    api: cleanUrl(pick("KAONA_API")),
    site,
    // "host/path" of the sign-in approval page, shown to the user; "" without a site.
    approvePage: site ? `${site.replace(/^https?:\/\//i, "")}/id/approve` : "",
    downloadsUrl: site ? `${site}/downloads#kaona-files` : "",
    bugRelay: cleanUrl(pick("KAONA_BUG_RELAY")),
    updateHosts: cleanHosts(pick("KAONA_UPDATE_HOSTS")),
    // the share service (share links); its origin only
    shareUrl: cleanUrl(pick("KAONA_SHARE_URL")),
  };
}

module.exports = { loadServices, cleanUrl, cleanHosts, KEYS, LOCAL_FILE };
