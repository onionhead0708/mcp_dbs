import { test } from "node:test";
import assert from "node:assert/strict";
import { vaultLocation, secretFromVault } from "../src/secrets/vault.js";
import { readKeychain } from "../src/secrets/keychain.js";

// Made-up values only: no real secret, host or profile.
const vault = (profiles, version = 2) => JSON.stringify({ version, profiles });
const SAMPLE = vault({
  "local-a": { password: "fake-password-a", ssh_passphrase: "fake-passphrase-a" },
  "local-b": { proxy_password: "fake-proxy-b" },
});

/** A keychain of items keyed by service and account; reads are recorded. */
function fakeKeychain(items) {
  const reads = [];
  const readItem = async (service, account) => {
    reads.push(`${service}/${account}`);
    return items[`${service}/${account}`] ?? null;
  };
  return { readItem, reads };
}

test("a DBDelve service maps to its vault and field", () => {
  assert.deepEqual(vaultLocation("dbdelve"), { vaultService: "dbdelve/secrets", field: "password" });
  assert.deepEqual(vaultLocation("dbdelve-dev"), { vaultService: "dbdelve-dev/secrets", field: "password" });
  assert.deepEqual(vaultLocation("dbdelve/ssh-passphrase"), { vaultService: "dbdelve/secrets", field: "ssh_passphrase" });
  assert.deepEqual(vaultLocation("dbdelve-dev/proxy-password"), { vaultService: "dbdelve-dev/secrets", field: "proxy_password" });
  assert.equal(vaultLocation("other-app"), null);
  assert.equal(vaultLocation("dbdelve/ssh-passphrase/extra"), null);
  assert.equal(vaultLocation("dbdelve/unknown"), null);
});

test("the secret of a profile is read from the vault by its field", () => {
  assert.equal(secretFromVault(SAMPLE, "local-a", "password"), "fake-password-a");
  assert.equal(secretFromVault(SAMPLE, "local-a", "ssh_passphrase"), "fake-passphrase-a");
  assert.equal(secretFromVault(SAMPLE, "local-b", "proxy_password"), "fake-proxy-b");
});

test("a profile or field the vault does not hold gives null", () => {
  assert.equal(secretFromVault(SAMPLE, "unknown", "password"), null);
  assert.equal(secretFromVault(SAMPLE, "local-b", "password"), null);
  assert.equal(secretFromVault(SAMPLE, "__proto__", "password"), null);
  assert.equal(secretFromVault(vault({ "local-c": null }), "local-c", "password"), null);
});

test("a vault that is not JSON, or from a newer DBDelve, is refused without quoting it", () => {
  assert.throws(() => secretFromVault("fake-not-json{", "local-a", "password"), (error) => {
    assert.match(error.message, /could not be read/);
    assert.ok(!error.message.includes("fake-not-json"));
    return true;
  });
  assert.throws(() => secretFromVault("[]", "local-a", "password"), /could not be read/);
  assert.throws(() => secretFromVault(vault({}, 3), "local-a", "password"), /version 3, newer than this server reads \(2\)/);
});

test("on macOS the vault is read first, and the item only when the vault has no secret", async () => {
  const { readItem, reads } = fakeKeychain({
    "dbdelve/secrets/vault": SAMPLE,
    "dbdelve/local-a": "fake-legacy-item",
  });
  assert.equal(await readKeychain("dbdelve", "local-a", { platform: "darwin", readItem }), "fake-password-a");
  assert.deepEqual(reads, ["dbdelve/secrets/vault"], "the vault answered, so no item was read");

  const second = fakeKeychain({ "dbdelve/secrets/vault": SAMPLE, "dbdelve/local-c": "fake-legacy-item" });
  assert.equal(await readKeychain("dbdelve", "local-c", { platform: "darwin", readItem: second.readItem }), "fake-legacy-item");
  assert.deepEqual(second.reads, ["dbdelve/secrets/vault", "dbdelve/local-c"]);
});

test("on macOS an SSH passphrase is read from the vault's ssh_passphrase field", async () => {
  const { readItem } = fakeKeychain({ "dbdelve/secrets/vault": SAMPLE });
  assert.equal(await readKeychain("dbdelve/ssh-passphrase", "local-a", { platform: "darwin", readItem }), "fake-passphrase-a");
});

test("a profile saved in neither the vault nor an item reads as null", async () => {
  const { readItem } = fakeKeychain({ "dbdelve/secrets/vault": SAMPLE });
  assert.equal(await readKeychain("dbdelve", "nobody", { platform: "darwin", readItem }), null);
});

test("off macOS the vault is never read: each secret is its own item", async () => {
  for (const platform of ["linux", "win32"]) {
    const { readItem, reads } = fakeKeychain({
      "dbdelve/secrets/vault": SAMPLE,
      "dbdelve/local-a": "fake-item-a",
    });
    assert.equal(await readKeychain("dbdelve", "local-a", { platform, readItem }), "fake-item-a");
    assert.deepEqual(reads, ["dbdelve/local-a"], platform);
  }
});
