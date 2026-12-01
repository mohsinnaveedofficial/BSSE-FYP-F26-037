const STORAGE_KEY = "opsintel-preview-account";
const RESET_STORAGE_KEY = "opsintel-password-reset";
const RESET_REQUEST_EVENT = "opsintel-password-reset-change";
const PASSWORD_ITERATIONS = 120000;
const RESET_LIFETIME_MS = 30 * 60 * 1000;

function encodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary);
}

function decodeBytes(encoded) {
  return Uint8Array.from(window.atob(encoded), (character) => character.charCodeAt(0));
}

async function derivePasswordHash(password, salt, iterations) {
  const key = await window.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await window.crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  return encodeBytes(new Uint8Array(bits));
}

function hashesMatch(expected, actual) {
  if (expected.length !== actual.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  }
  return mismatch === 0;
}

export function getPreviewAccount() {
  const savedAccount = window.localStorage.getItem(STORAGE_KEY);
  if (!savedAccount) return null;

  const account = JSON.parse(savedAccount);
  if (!account || typeof account !== "object" || typeof account.email !== "string") {
    throw new Error("The saved preview account is invalid.");
  }

  return account;
}

export function savePreviewAccount(account) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(account));
}

export async function createPasswordCredential(password) {
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const passwordSalt = encodeBytes(salt);
  const passwordHash = await derivePasswordHash(password, salt, PASSWORD_ITERATIONS);

  return { passwordSalt, passwordHash, passwordIterations: PASSWORD_ITERATIONS };
}

export async function verifyPreviewPassword(account, password) {
  if (typeof account.passwordSalt !== "string" || typeof account.passwordHash !== "string") {
    return false;
  }

  const iterations = Number.isInteger(account.passwordIterations)
    ? account.passwordIterations
    : PASSWORD_ITERATIONS;
  const actualHash = await derivePasswordHash(
    password,
    decodeBytes(account.passwordSalt),
    iterations,
  );

  return hashesMatch(account.passwordHash, actualHash);
}

export function getPasswordResetRequest() {
  const savedRequest = window.localStorage.getItem(RESET_STORAGE_KEY);
  if (!savedRequest) return null;

  const request = JSON.parse(savedRequest);
  if (
    !request ||
    typeof request !== "object" ||
    typeof request.email !== "string" ||
    typeof request.token !== "string" ||
    typeof request.expiresAt !== "number"
  ) {
    throw new Error("The saved password reset request is invalid.");
  }

  return request;
}

export function subscribeToPasswordResetRequest(callback) {
  const onStorage = (event) => {
    if (event.key === RESET_STORAGE_KEY) callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(RESET_REQUEST_EVENT, callback);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(RESET_REQUEST_EVENT, callback);
  };
}

export function getPasswordResetRequestSnapshot() {
  return window.localStorage.getItem(RESET_STORAGE_KEY) ?? "";
}

export function getServerPasswordResetRequestSnapshot() {
  return null;
}

export function createPasswordResetRequest(email) {
  const token = Array.from(window.crypto.getRandomValues(new Uint8Array(32)))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const request = {
    email: email.trim().toLowerCase(),
    token,
    expiresAt: Date.now() + RESET_LIFETIME_MS,
  };

  window.localStorage.setItem(RESET_STORAGE_KEY, JSON.stringify(request));
  window.dispatchEvent(new Event(RESET_REQUEST_EVENT));
  return request;
}

export function consumePasswordResetRequest(token) {
  const request = getPasswordResetRequest();
  if (!request || request.token !== token || request.expiresAt <= Date.now()) return false;

  window.localStorage.removeItem(RESET_STORAGE_KEY);
  window.dispatchEvent(new Event(RESET_REQUEST_EVENT));
  return true;
}
