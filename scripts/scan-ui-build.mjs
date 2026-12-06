import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Post-build security gate.
 *
 * Fails the UI build if the browser bundle contains:
 * - API-key or private-key variable names
 * - Node-only modules (`node:fs`, `node:module`, `createRequire`)
 * - an unexplained 32-byte hex value (potential raw private key)
 * - any literal secret read from .env
 *
 * 32-byte values are allowed only when they are public identifiers already
 * present in the recorded evidence, generated data, or source constants
 * (tx hashes, namehashes, EIP-712 typehashes). A bundled private key cannot
 * pass that attribution test.
 */

const DIST = "ui/dist";
const FORBIDDEN = [
  "UNISWAP_API_KEY",
  "PRIVATE_KEY",
  "OWNER_PRIVATE_KEY",
  "AGENT_PRIVATE_KEY",
  "AGENT_B_PRIVATE_KEY",
  "CONCORDIUM_SIGNING_KEY",
  "node:fs",
  "node:module",
  "createRequire",
  "dotenv/config",
  "decoder-parity.node.test",
];

/**
 * The SDK package name appears once as human-readable UI copy ("Reference
 * decoder (@uniswap/universal-router-sdk ...)"), which is allowed. What must
 * never appear is a module import, require, or vendored path for the package.
 */
const FORBIDDEN_MODULE_PATTERNS = [
  /from\s*["'`]@uniswap\/universal-router-sdk/,
  /require\(\s*["'`]@uniswap\/universal-router-sdk/,
  /node_modules\/@uniswap\/universal-router-sdk/,
  /CommandParser\.parseCalldata/,
  /parseV3PathExactIn/,
];

/**
 * Public 32-byte constants that ship inside viem's curve / ABI code. These are
 * protocol constants, not secrets, and cannot be removed from the bundle.
 */
const PUBLIC_32_BYTE = new Set([
  "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f", // secp256k1 field
  "0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141", // secp256k1 order
  "0x7ae96a2b657c07106e64479eac3434e99cf0497512f58995c1396c28719501ee", // sqrt(-3) mod p
]);

function isPublicBytecode(value) {
  // ABI-encoded init/runtime bytecode, the ERC-6492 magic value, and viem's
  // repeated test constants all start with these long public nibble runs.
  return (
    value.startsWith("0x6080") ||
    value.startsWith("0x80108010") ||
    value.startsWith("0x64926492")
  );
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function hex64Values(text) {
  return [...text.matchAll(/0x[0-9a-fA-F]{64}/g)].map((match) => match[0].toLowerCase());
}

function collectAttributable(dir, files) {
  const set = new Set();
  for (const file of files) {
    if (!/\.(ts|tsx|json|js|mjs)$/.test(file)) continue;
    try {
      const text = readFileSync(file, "utf8");
      for (const value of hex64Values(text)) set.add(value);
    } catch {
      /* ignore unreadable */
    }
  }
  void dir;
  return set;
}

function sourceFiles() {
  const files = [];
  for (const root of ["src", "data", "ui/src"]) {
    if (!existsSync(root)) continue;
    files.push(...walk(root));
  }
  return files;
}

function envSecrets() {
  const secrets = [];
  if (!existsSync(".env")) return secrets;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]*(?:KEY|SECRET|MNEMONIC|TOKEN)[A-Z0-9_]*)=(.+)$/i.exec(line.trim());
    if (match && match[2] !== undefined && match[2].length >= 8) {
      secrets.push({ name: match[1], value: match[2].trim() });
    }
  }
  return secrets;
}

/**
 * A private key is a 32-byte hex literal assigned to a key-like identifier or
 * paired with key-like wording. Public tx hashes and curve constants elsewhere
 * in the bundle must not trip the gate.
 */
const PRIVATE_KEY_CONTEXT =
  /(?:private[_-]?key|secret[_-]?key|mnemonic|seed[_-]?phrase)["'`]?\s*[:=]\s*["'`]?(0x[0-9a-fA-F]{64})/gi;

function main() {
  if (!existsSync(DIST)) {
    console.error(`scan failed: ${DIST} does not exist; run the Vite build first`);
    process.exit(1);
  }

  const distFiles = walk(DIST);
  const attributable = collectAttributable(DIST, sourceFiles());
  const secrets = envSecrets();
  const failures = [];
  let hexCount = 0;

  for (const file of distFiles) {
    const text = readFileSync(file, "utf8");
    const label = relative(".", file);

    for (const pattern of FORBIDDEN) {
      if (text.includes(pattern)) failures.push(`${label}: forbidden string "${pattern}"`);
    }
    for (const pattern of FORBIDDEN_MODULE_PATTERNS) {
      if (pattern.test(text)) {
        failures.push(`${label}: forbidden SDK module reference (${pattern})`);
      }
    }
    for (const secret of secrets) {
      if (text.includes(secret.value)) {
        failures.push(`${label}: .env value for ${secret.name} leaked into the bundle`);
      }
    }
    for (const match of text.matchAll(PRIVATE_KEY_CONTEXT)) {
      failures.push(`${label}: private-key-shaped literal assigned to a key name (${match[1]})`);
    }
    for (const value of hex64Values(text)) {
      hexCount += 1;
      if (
        !attributable.has(value) &&
        !PUBLIC_32_BYTE.has(value) &&
        !isPublicBytecode(value)
      ) {
        failures.push(`${label}: unattributed 32-byte hex value ${value}`);
      }
    }
  }

  console.log(
    `scan: ${distFiles.length} files, ${hexCount} 32-byte hex values, ` +
      `${secrets.length} env secrets checked`,
  );
  console.log(
    `scan: forbidden strings [${FORBIDDEN.join(", ")}]`,
  );

  if (failures.length > 0) {
    console.error("scan: FAIL");
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  console.log(
    "scan: OK — no API key, private key, node:fs, node:module, or createRequire in dist",
  );
}

main();
