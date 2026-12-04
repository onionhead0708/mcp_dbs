// DBDelve on macOS keeps every saved secret of one variant in a single
// keychain item, the vault (ADR-46): service `<variant>/secrets`, account
// `vault`, value a JSON document:
//   { "version": 2, "profiles": { "<profile id>": { "password", "ssh_passphrase", "proxy_password" } } }
// Linux and Windows keep one item per secret, as before; this module is only
// used on macOS.

/** The account the vault item is saved under. */
export const VAULT_ACCOUNT = "vault";

/** The newest vault version this server reads. Newer vaults are refused. */
export const SUPPORTED_VAULT_VERSION = 2;

const FIELDS = {
  "": "password",
  "ssh-passphrase": "ssh_passphrase",
  "proxy-password": "proxy_password",
};

/**
 * Where a DBDelve keychain item's secret lives in the vault, from the item's
 * service name: `dbdelve[-variant]` for a password, `…/ssh-passphrase` for an
 * SSH passphrase, `…/proxy-password` for a proxy password. Null for anything
 * else.
 */
export function vaultLocation(service) {
  const match = /^(dbdelve(?:-[^/]+)?)(?:\/(ssh-passphrase|proxy-password))?$/.exec(service);
  if (!match) return null;
  return { vaultService: `${match[1]}/secrets`, field: FIELDS[match[2] ?? ""] };
}

/**
 * The secret saved for `profileId` in the vault's JSON text, or null when the
 * vault holds none. Throws, without quoting the vault, when the text is not a
 * vault this server can read.
 */
export function secretFromVault(text, profileId, field) {
  let vault;
  try {
    vault = JSON.parse(text);
  } catch {
    throw new Error("the DBDelve vault in the OS password store could not be read");
  }
  if (vault === null || typeof vault !== "object" || typeof vault.version !== "number") {
    throw new Error("the DBDelve vault in the OS password store could not be read");
  }
  if (vault.version > SUPPORTED_VAULT_VERSION) {
    throw new Error(`the DBDelve vault is version ${vault.version}, newer than this server reads (${SUPPORTED_VAULT_VERSION}); update mcp-dbs`);
  }
  const profiles = vault.profiles;
  if (profiles === null || typeof profiles !== "object" || !Object.hasOwn(profiles, profileId)) return null;
  const saved = profiles[profileId];
  const value = saved !== null && typeof saved === "object" ? saved[field] : undefined;
  return typeof value === "string" ? value : null;
}
