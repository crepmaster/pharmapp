/**
 * Lot H1 (step-4 contract, REQ-4-SEC-01; the contract is still a draft,
 * not yet in `main`) — `createAdminUser` is gone.
 *
 * The HTTP endpoint created an Auth user plus an `admins/{uid}` document
 * for any anonymous POST, with the role the caller chose (`admin` by
 * default, `super_admin` on request): its authentication check was a
 * commented-out TODO. The fix removes the export, its handler
 * and the service method behind it, so no deployed code path can mint an
 * admin any more. The deployed copy is deleted by the deploy circuit
 * (`allowedDeletions` of the staging profile; the prod list follows
 * REQ-4-DEL-01).
 *
 * These tests look at the module surface itself, the same surface
 * firebase-tools reads to decide which Functions exist.
 */
import { jest } from "@jest/globals";

jest.mock("firebase-admin/app", () => ({
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(),
}));

// Firestore and Auth return one shared instance each, so the test can see
// the very object the service captured when its class was loaded.
jest.mock("firebase-admin/firestore", () => {
  const db = {
    collection: jest.fn(),
    runTransaction: jest.fn(),
  };
  return {
    getFirestore: jest.fn(() => db),
    FieldValue: {
      serverTimestamp: jest.fn(() => "mock-timestamp"),
      increment: jest.fn((n: number) => ({ __op: "increment", n })),
    },
    Timestamp: { fromDate: jest.fn((d: Date) => ({ __date: d })) },
  };
});

jest.mock("firebase-admin/auth", () => {
  const auth = {
    createUser: jest.fn(),
    deleteUser: jest.fn(),
    getUserByEmail: jest.fn(),
    setCustomUserClaims: jest.fn(),
    verifyIdToken: jest.fn(),
  };
  return { getAuth: jest.fn(() => auth) };
});

jest.mock("firebase-functions/params", () => ({
  defineSecret: jest.fn(() => ({ value: () => "token" })),
}));

jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

import * as index from "../index.js";
import * as authFunctions from "../auth/unified-auth-functions.js";
import { UnifiedAuthService } from "../shared/auth/unified-auth-service.js";

describe("createAdminUser retirement (lot H1)", () => {
  it("is not exported by the Functions entry point", () => {
    const names = Object.keys(index);
    // Positive control: the surface is really read (a vacuous empty list
    // would make the negative assertion pass for nothing).
    expect(names).toEqual(expect.arrayContaining([
      "health", "createPharmacyUser", "createCourierUser", "cleanupTestUserUnified",
    ]));
    expect(names).not.toContain("createAdminUser");
  });

  it("is not exported by the unified auth module", () => {
    // Pinned on purpose: any new export of this module creates a public
    // HTTP endpoint and must show up in review through this test.
    expect(Object.keys(authFunctions).sort()).toEqual([
      "cleanupTestUserUnified",
      "createCourierUser",
      "createPharmacyUser",
    ]);
  });

  it("leaves no service method able to create an admin", () => {
    expect(
      (UnifiedAuthService as unknown as Record<string, unknown>).createAdminUser
    ).toBeUndefined();
  });

  it("refuses an admin user type before any Auth or Firestore write", async () => {
    const { getAuth } = jest.requireMock("firebase-admin/auth") as {
      getAuth: () => Record<string, jest.Mock>;
    };
    const { getFirestore } = jest.requireMock("firebase-admin/firestore") as {
      getFirestore: () => Record<string, jest.Mock>;
    };
    const auth = getAuth();
    const db = getFirestore();
    // The cast stands for a JavaScript caller or a stale call site: the
    // type system no longer allows "admin", the runtime check must too.
    const params = {
      userType: "admin",
      email: "someone@example.com",
      password: "secret-123",
      profileData: { role: "super_admin" },
    } as unknown as Parameters<typeof UnifiedAuthService.createUserWithProfile>[0];

    await expect(UnifiedAuthService.createUserWithProfile(params))
      .rejects.toThrow("Unsupported user type: admin");
    expect(auth.createUser).not.toHaveBeenCalled();
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(db.collection).not.toHaveBeenCalled();
  });

  it("still reaches Auth for a pharmacy user type (control for the test above)", async () => {
    const { getAuth } = jest.requireMock("firebase-admin/auth") as {
      getAuth: () => Record<string, jest.Mock>;
    };
    const auth = getAuth();
    auth.createUser.mockClear();
    auth.createUser.mockImplementationOnce(async () => {
      throw new Error("stop after createUser");
    });

    await expect(UnifiedAuthService.createUserWithProfile({
      userType: "pharmacy",
      email: "someone@example.com",
      password: "secret-123",
      profileData: {},
    })).rejects.toThrow("stop after createUser");
    // Proves the spies above are the instance the service really uses:
    // without this, "not called" could pass on a disconnected mock.
    expect(auth.createUser).toHaveBeenCalledTimes(1);
  });
});
