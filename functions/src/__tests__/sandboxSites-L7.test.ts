/**
 * Step-3 contract, lot L7 / proof P10 (a)-(d).
 *
 * For each exported sandbox site of contract §2.3-13, the REAL export is
 * called (not only `sandboxGate`):
 *   - sandboxCredit, sandboxDebit        (index.ts, onRequest)
 *   - sandboxSubscriptionSuccess          (onCall)
 *   - sandboxAdvanceWithdrawal            (onCall)
 *   - sandboxDeliveryAdvance              (onCall, representative of the
 *                                          sites that use sandboxGate directly)
 *
 * Matrix:
 *   (a) FUNCTIONS_EMULATOR=true alone on `mediexchange`         → refused
 *   (b) SANDBOX_ENABLED=true alone on `mediexchange`            → refused BY THE SITE
 *   (c) SANDBOX_ENABLED=true + FUNCTIONS_EMULATOR=true on prod  → refused
 *   (d) SANDBOX_ENABLED=true on `mediexchange-staging`          → guard passed
 *
 * "By the site itself": every module is loaded with SANDBOX_ENABLED unset, so
 * the module-load `assertSandboxAllowedForProject()` of other modules is a
 * no-op and cannot be what refuses. The environment is changed per test,
 * after loading, which is exactly the situation the module-load assertion
 * does not cover.
 *
 * Refusal requests are otherwise VALID (authenticated, well-formed), so that
 * a missing guard would proceed to Firestore. Every Firestore access throws
 * and is counted: a refusal must leave the counter at zero.
 */
import { jest } from "@jest/globals";

delete process.env.SANDBOX_ENABLED;
delete process.env.FUNCTIONS_EMULATOR;

const firestoreCalls: string[] = [];
function touched(what: string): never {
  firestoreCalls.push(what);
  throw new Error(`UNEXPECTED_FIRESTORE_ACCESS: ${what}`);
}

jest.mock("firebase-admin/app", () => ({
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(),
}));

jest.mock("firebase-admin/firestore", () => ({
  getFirestore: jest.fn(() => ({
    collection: (col: string) => touched(`collection(${col})`),
    doc: (path: string) => touched(`doc(${path})`),
    runTransaction: () => touched("runTransaction"),
    batch: () => touched("batch"),
  })),
  FieldValue: {
    increment: jest.fn((n: number) => ({ __op: "increment", n })),
    serverTimestamp: jest.fn(() => "ts"),
    delete: jest.fn(() => "delete"),
    arrayUnion: jest.fn(() => "arrayUnion"),
  },
  Timestamp: {
    fromDate: jest.fn((d: Date) => ({ __date: d })),
    now: jest.fn(() => ({ __ts: "now" })),
  },
}));

jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
  log: jest.fn(),
}));

jest.mock("firebase-functions/params", () => ({
  defineSecret: jest.fn(() => ({ value: () => "token" })),
}));

jest.mock("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({
    createUser: jest.fn(),
    deleteUser: jest.fn(),
    getUser: jest.fn(async () => ({ email: "sandbox@promoshake.net" })),
    getUserByEmail: jest.fn(),
    setCustomUserClaims: jest.fn(),
    verifyIdToken: jest.fn(),
  })),
}));

import functionsTest from "firebase-functions-test";
const testFns = functionsTest();

import { sandboxCredit, sandboxDebit } from "../index.js";
import { sandboxSubscriptionSuccess } from "../sandboxSubscriptionSuccess.js";
import { sandboxAdvanceWithdrawal } from "../sandboxAdvanceWithdrawal.js";
import { sandboxDeliveryAdvance } from "../sandboxDeliveryAdvance.js";

const ENV_KEYS = ["SANDBOX_ENABLED", "FUNCTIONS_EMULATOR", "GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT"] as const;
const SNAPSHOT = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

afterAll(() => {
  for (const k of ENV_KEYS) {
    const v = SNAPSHOT[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  testFns.cleanup();
});

beforeEach(() => {
  firestoreCalls.length = 0;
});

type Env = { SANDBOX_ENABLED?: string; FUNCTIONS_EMULATOR?: string; project: string };

function setEnv(env: Env): void {
  for (const k of ENV_KEYS) delete process.env[k];
  if (env.SANDBOX_ENABLED !== undefined) process.env.SANDBOX_ENABLED = env.SANDBOX_ENABLED;
  if (env.FUNCTIONS_EMULATOR !== undefined) process.env.FUNCTIONS_EMULATOR = env.FUNCTIONS_EMULATOR;
  process.env.GCLOUD_PROJECT = env.project;
}

const REFUSED_CASES: Array<[string, Env]> = [
  ["(a) FUNCTIONS_EMULATOR=true alone on mediexchange", { FUNCTIONS_EMULATOR: "true", project: "mediexchange" }],
  ["(b) SANDBOX_ENABLED=true alone on mediexchange", { SANDBOX_ENABLED: "true", project: "mediexchange" }],
  [
    "(c) SANDBOX_ENABLED=true + FUNCTIONS_EMULATOR=true on mediexchange",
    { SANDBOX_ENABLED: "true", FUNCTIONS_EMULATOR: "true", project: "mediexchange" },
  ],
];
const STAGING: Env = { SANDBOX_ENABLED: "true", project: "mediexchange-staging" };

// ---------------------------------------------------------------------------
// onRequest sites (index.ts)
// ---------------------------------------------------------------------------

function mockRes() {
  const res: Record<string, unknown> = { statusCode: 200, body: undefined };
  const headers: Record<string, unknown> = {};
  res.on = jest.fn(() => res);
  res.once = jest.fn(() => res);
  res.emit = jest.fn(() => false);
  res.removeListener = jest.fn(() => res);
  res.end = jest.fn(() => res);
  res.getHeader = jest.fn((k: string) => headers[k]);
  res.setHeader = jest.fn((k: string, v: unknown) => {
    headers[k] = v;
    return res;
  });
  res.removeHeader = jest.fn((k: string) => {
    delete headers[k];
    return res;
  });
  res.status = jest.fn((c: number) => {
    res.statusCode = c;
    return res;
  });
  res.json = jest.fn((p: unknown) => {
    res.body = p;
    return res;
  });
  res.send = jest.fn((p: unknown) => {
    res.body = p;
    return res;
  });
  return res;
}

function mockReq(body: Record<string, unknown>) {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    get: jest.fn(() => undefined),
    ip: "127.0.0.1",
    query: {},
  };
}

const REQUEST_SITES: Array<[string, unknown]> = [
  ["sandboxCredit", sandboxCredit],
  ["sandboxDebit", sandboxDebit],
];

describe.each(REQUEST_SITES)("%s (index.ts, real export)", (_name, fn) => {
  const call = async (body: Record<string, unknown>) => {
    const res = mockRes();
    await (fn as (q: unknown, s: unknown) => Promise<void>)(mockReq(body), res);
    return res;
  };

  test.each(REFUSED_CASES)("%s → 403 SANDBOX_DISABLED, no Firestore access", async (_label, env) => {
    setEnv(env);
    const res = await call({ userId: "u1", amount: 10 });
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ code: "SANDBOX_DISABLED" });
    expect(firestoreCalls).toEqual([]);
  });

  test("(d) SANDBOX_ENABLED=true on mediexchange-staging → guard passed (next guard answers)", async () => {
    setEnv(STAGING);
    const res = await call({}); // invalid body: the validation guard answers, before Firestore
    expect(res.statusCode).not.toBe(403);
    expect(res.body).not.toMatchObject({ code: "SANDBOX_DISABLED" });
    expect(res.statusCode).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// onCall sites
// ---------------------------------------------------------------------------

type Wrapped = (req: unknown) => Promise<unknown>;

const CALL_SITES: Array<[string, Wrapped, Record<string, unknown>, string]> = [
  [
    "sandboxSubscriptionSuccess",
    testFns.wrap(sandboxSubscriptionSuccess as never) as unknown as Wrapped,
    { planName: "basic" },
    "failed-precondition",
  ],
  [
    "sandboxAdvanceWithdrawal",
    testFns.wrap(sandboxAdvanceWithdrawal as never) as unknown as Wrapped,
    { requestId: "r1", targetStatus: "completed" },
    "permission-denied",
  ],
  [
    "sandboxDeliveryAdvance",
    testFns.wrap(sandboxDeliveryAdvance as never) as unknown as Wrapped,
    { deliveryId: "d1", action: "pickup" },
    "failed-precondition",
  ],
];

const AUTH = { uid: "u1", token: { email: "sandbox@promoshake.net" } };

describe.each(CALL_SITES)("%s (real export)", (_name, wrapped, data, refusalCode) => {
  test.each(REFUSED_CASES)(`%s → ${refusalCode} by the site, no Firestore access`, async (_label, env) => {
    setEnv(env);
    await expect(wrapped({ data, auth: AUTH })).rejects.toMatchObject({ code: refusalCode });
    expect(firestoreCalls).toEqual([]);
  });

  test("(d) SANDBOX_ENABLED=true on mediexchange-staging → guard passed (auth guard answers)", async () => {
    setEnv(STAGING);
    await expect(wrapped({ data, auth: undefined })).rejects.toMatchObject({ code: "unauthenticated" });
    expect(firestoreCalls).toEqual([]);
  });
});
