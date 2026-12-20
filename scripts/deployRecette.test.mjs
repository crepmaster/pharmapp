/**
 * L5 — the staging recette phase, driven through the in-memory world of
 * deployRecette.sim.mjs (real fund and stock model, strict callables).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { PROFILES } from "./deployProfiles.mjs";
import { runRecette, remainingActions, classifyInFlight, planReseed, reseedWritesToApply, applyReseedInTx,
  expectedWalletDeltas, checkConservation, JOURNEY } from "./deployRecette.mjs";
import { redactSecrets, recettePasswords } from "./deployChecks.mjs";
import { NOW, DAY, fixtureDoc, world, stateOf, io, interrupted } from "./deployRecette.sim.mjs";

const profile = PROFILES.staging;
const FX = profile.recette;
const SHA = "a".repeat(40);
const U = FX.uids;

class Refusal extends Error {
  constructor(v) { super(v.message); this.code = v.code; }
}
const fail = (v) => { throw new Refusal(v); };

const proof = { status: "verified", gitSha: SHA };
const run = (w, p = proof) => runRecette({ profile, sha: SHA, proof: p, io: io(w), say: () => {}, fail });
async function refused(w, p) {
  try { await run(w, p); } catch (e) { if (e instanceof Refusal) return e; throw e; }
  assert.fail("expected a refusal");
}
const tradeCalls = (w) => w.calls.filter((c) => c.startsWith("createExchangeProposal"));
const SIGN_INS = ["signIn seller", "signIn buyer", "signIn courier"];

describe("L5 recette — happy path", () => {
  test("clean world: sale then exchange, deltas verified, receipt of this SHA written last", async () => {
    const w = world();
    const receipt = await run(w);
    assert.deepEqual(Object.keys(receipt).sort(), ["completedAt", "exchangeProposalId", "gitSha", "saleProposalId"]);
    assert.equal(w.receipt.gitSha, SHA);
    assert.equal(w.proposals.get(receipt.saleProposalId).details.type, "purchase");
    assert.equal(w.proposals.get(receipt.exchangeProposalId).details.type, "exchange");
    for (const r of ["seller", "buyer"]) assert.deepEqual([w.wallets[r].held, w.wallets[r].deducted], [0, 0]);
    // Net effect of one recette on the wallets (GHS × 100 for pharmacies).
    assert.equal(w.wallets.buyer.available, 500_000 - 4100 - 1200);
    assert.equal(w.wallets.seller.available, 500_000 + 2100 - 1200);
    assert.equal(w.wallets.courier.available, 20 + 24);
    assert.deepEqual([w.lots.seller.availableQuantity, w.lots.buyer.availableQuantity], [50 - 2 - 3, 40 - 4]);
    assert.deepEqual(w.progress.slice(-2), ["exchange: wallet and stock deltas verified", "seller lot unpublished"]);
    assert.equal(w.lots.seller.availabilitySettings.availableForExchange, false, "no third party can leave a proposal on it");
    assert.ok(w.progress.includes("repair: 0 cancelled, 0 completed"));
    assert.deepEqual(w.writes, [], "a healthy world needs no reseed");
    assert.equal(w.cleared, 1, "the previous receipt is cleared once, first");
    assert.deepEqual(w.calls.slice(0, 3), SIGN_INS, "the three accounts sign in before anything else");
  });
});

describe("L5 recette — repair of an interrupted run (REQ-3-RECETTE-02), real callables only", () => {
  for (const [type, done] of [["purchase", 0], ["purchase", 3], ["exchange", 2], ["exchange", 6]]) {
    test(`${type} stopped after ${done} journey steps: driven to completion with exactly the remaining actions`, async () => {
      const w = world(interrupted(type, done));
      await run(w);
      const repaired = [...w.proposals.values()][0];
      assert.equal(repaired.status, "completed");
      const steps = type === "exchange" ? 8 : 4;
      const expectedRepair = JOURNEY.slice(Math.max(0, done - 1), steps).map(([a]) => `sandboxDeliveryAdvance courier ${a}`);
      const firstTrade = w.calls.indexOf("publishLot");
      const repairCalls = w.calls.slice(3, firstTrade).filter((c) => c.startsWith("sandboxDeliveryAdvance"));
      assert.deepEqual(repairCalls, expectedRepair);
      assert.equal(w.calls.slice(3, firstTrade).includes("assignCourierToDelivery courier"), done === 0);
      assert.equal(tradeCalls(w).length, 2, "the fresh sale and exchange still ran");
      for (const r of ["seller", "buyer"]) assert.deepEqual([w.wallets[r].held, w.wallets[r].deducted], [0, 0]);
    });
  }

  test("exchange whose return receipt is recorded but not settled: confirm_return_delivered is called once more", async () => {
    // The hand-driven run stops before confirm_return_delivered; the journey
    // is then set to what a crash between the receipt transaction and the
    // settlement leaves (receipt recorded, nothing settled).
    const w = world((x) => {
      interrupted("exchange", 8)(x);
      const d = [...x.deliveries.values()][0];
      d.sandboxJourney.returnPhase = "return_delivered";
      d.stockTransit.return.state = "received_pending";
    });
    const d = [...w.deliveries.values()][0];
    assert.equal(w.proposals.get(d.proposalId).status, "accepted", "precondition: the interrupted exchange is not settled");
    await run(w);
    const repairCalls = w.calls.slice(3, w.calls.indexOf("publishLot"));
    assert.deepEqual(repairCalls, ["sandboxDeliveryAdvance courier confirm_return_delivered"]);
    assert.equal(w.proposals.get(d.proposalId).status, "completed");
  });

  test("pending fixture proposal: cancelled by its proposer, its hold released, nothing else", async () => {
    const w = world(interrupted("purchase", -1));
    assert.equal(w.wallets.buyer.held, 3100, "precondition: the pending purchase holds the buyer's funds");
    await run(w);
    assert.equal([...w.proposals.values()][0].status, "cancelled");
    assert.deepEqual(w.calls.slice(3, w.calls.indexOf("publishLot")), ["cancelExchangeProposal buyer cancel"]);
  });

  test("pending fixture exchange: cancelled, the offered lot's reservation released", async () => {
    const w = world(interrupted("exchange", -1));
    assert.equal(w.lots.buyer.reservedQuantity, 4, "precondition: the offered lot is reserved at create");
    await run(w);
    assert.equal([...w.proposals.values()][0].status, "cancelled");
    assert.equal(tradeCalls(w).length, 2);
  });

  test("accepted trade with an inactive courier and a buyer too poor for its fee share: repaired thanks to the accounts reseed run first", async () => {
    const w = world((x) => {
      interrupted("purchase", 0)(x);
      x.wallets.buyer.available = 0;
      x.profiles.courier.isActive = false;
    });
    await run(w);
    assert.equal([...w.proposals.values()][0].status, "completed");
    const firstRepair = w.calls.indexOf("assignCourierToDelivery courier");
    assert.ok(w.calls.indexOf(`reseed couriers/${U.courier}`) > -1 && w.calls.indexOf(`reseed couriers/${U.courier}`) < firstRepair);
    assert.ok(w.calls.indexOf(`reseed wallets/${U.buyer}`) > -1 && w.calls.indexOf(`reseed wallets/${U.buyer}`) < firstRepair);
    assert.equal(tradeCalls(w).length, 2);
  });

  test("an accepted trade at an unreviewed fee is NOT driven forward: RECETTE_FEE_CHANGED, no sandbox action, no money captured", async () => {
    const w = world((x) => { x.fees.purchase = 25; interrupted("purchase", 3)(x); });
    const deducted = w.wallets.buyer.deducted;
    assert.equal((await refused(w)).code, "RECETTE_FEE_CHANGED");
    assert.equal(w.calls.some((c) => c.startsWith("sandboxDeliveryAdvance")), false);
    assert.equal(w.wallets.buyer.deducted, deducted, "the buyer's funds are not captured");
    assert.equal(w.wallets.courier.available, 0);
  });

  test("a repaired trade that ends terminated instead of settled → RECETTE_REPAIR_NOT_SETTLED, no trade", async () => {
    const w = world((x) => { interrupted("purchase", 3)(x); x.terminateInsteadOfSettle = true; });
    assert.equal((await refused(w)).code, "RECETTE_REPAIR_NOT_SETTLED");
    assert.equal(tradeCalls(w).length, 0);
    assert.equal(w.receipt, null);
  });

  for (const field of ["held", "deducted"]) {
    test(`funds still ${field} after repair (another flow) block before any trade`, async () => {
      const w = world((x) => { x.wallets.buyer[field] = 500; });
      assert.equal((await refused(w)).code, "RECETTE_FUNDS_HELD");
      assert.equal(tradeCalls(w).length, 0);
      assert.deepEqual(w.writes, []);
    });
  }

  test("a settlement that leaves the buyer's deducted funds in place → RECETTE_FUNDS_HELD on the next run", async () => {
    const w = world((x) => { interrupted("purchase", 3)(x); x.leakDeducted = true; });
    assert.equal((await refused(w)).code, "RECETTE_FUNDS_HELD");
    assert.equal(tradeCalls(w).length, 0);
  });

  test("stock still reserved after repair blocks before any trade", async () => {
    const w = world((x) => { x.lots.buyer.reservedQuantity = 4; });
    assert.equal((await refused(w)).code, "RECETTE_STOCK_RESERVED");
    assert.equal(tradeCalls(w).length, 0);
  });
});

describe("L5 recette — reseed bounded to fixtures (REQ-3-RECETTE-01)", () => {
  test("low wallet, low stock, expired subscription, unavailable courier: reseeded, then the trades run", async () => {
    const w = world((x) => {
      x.wallets.buyer.available = 1000;
      x.lots.seller.availableQuantity = 4;
      x.profiles.seller.subscriptionEndDate = new Date(NOW - DAY);
      x.profiles.courier.isAvailable = false;
    });
    await run(w);
    assert.deepEqual(w.writes.sort(), [`couriers/${U.courier}`, `pharmacies/${U.seller}`,
      `pharmacy_inventory/${FX.lots.seller}`, `wallets/${U.buyer}`].sort());
    assert.equal(tradeCalls(w).length, 2);
  });

  test("a credit landing between plan and write is kept: the top-up is skipped, not overwritten", async () => {
    const w = world((x) => {
      x.wallets.buyer.available = 1000;
      x.beforeReseed = (y) => { y.wallets.buyer.available = 900_000; };
    });
    await run(w);
    assert.deepEqual(w.writes, [], "the top-up was skipped");
    assert.equal(w.wallets.buyer.available, 900_000 - 4100 - 1200);
  });

  test("a fixture document without the marker → RECETTE_FIXTURE_MISSING, nothing written", async () => {
    const w = world((x) => { delete x.wallets.seller.demoFixture; });
    assert.equal((await refused(w)).code, "RECETTE_FIXTURE_MISSING");
    assert.deepEqual(w.writes, []);
    assert.equal(tradeCalls(w).length, 0);
  });

  test("a fixture lot expiring within 30 days → RECETTE_FIXTURE_EXPIRED, nothing written, no trade", async () => {
    const w = world((x) => { x.lots.seller.batch.expirationDate = new Date(NOW + 10 * DAY); });
    assert.equal((await refused(w)).code, "RECETTE_FIXTURE_EXPIRED");
    assert.deepEqual(w.writes, []);
    assert.equal(tradeCalls(w).length, 0);
  });

  test("planReseed: the stock stage refuses held or deducted funds; the accounts stage only tops up `available`", () => {
    for (const field of ["held", "deducted"]) {
      const state = stateOf(world());
      state.wallets.buyer.available = 0;
      state.wallets.buyer[field] = 10;
      assert.equal(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "stock" }).code, "RECETTE_FUNDS_HELD");
      const accounts = planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" });
      assert.equal(accounts.ok, true);
      assert.deepEqual(accounts.writes, [{ path: `wallets/${U.buyer}`, role: "buyer",
        data: { available: FX.minWalletUnits }, onlyIfBelow: { available: FX.minWalletUnits } }]);
    }
    assert.throws(() => planReseed({ state: stateOf(world()), fixtures: FX, nowMs: NOW }), TypeError);
  });

  test("reseedWritesToApply (the transaction guard realDeps runs): marker, role, expect, onlyIfBelow", () => {
    const top = { path: "wallets/b", role: "buyer", data: { available: 120000 }, onlyIfBelow: { available: 120000 } };
    const lot = { path: "pharmacy_inventory/l", role: "seller", data: { availableQuantity: 50 },
      expect: { reservedQuantity: 0 }, onlyIfBelow: { availableQuantity: 5 } };
    const fx = (role, extra) => fixtureDoc(role, extra);
    assert.deepEqual(reseedWritesToApply({ writes: [top], docs: [fx("buyer", { available: 1000 })], marker: FX.marker }), [top]);
    assert.deepEqual(reseedWritesToApply({ writes: [top], docs: [fx("buyer", { available: 130000 })], marker: FX.marker }), [],
      "a balance that rose meanwhile is kept");
    assert.throws(() => reseedWritesToApply({ writes: [top], docs: [null], marker: FX.marker }), /no longer/);
    assert.throws(() => reseedWritesToApply({ writes: [top], docs: [fx("seller", { available: 0 })], marker: FX.marker }), /no longer/);
    assert.throws(() => reseedWritesToApply({ writes: [top], docs: [{ demoRole: "buyer", available: 0 }], marker: FX.marker }), /no longer/);
    assert.throws(() => reseedWritesToApply({ writes: [lot], docs: [fx("seller", { availableQuantity: 1, reservedQuantity: 2 })], marker: FX.marker }),
      /reservedQuantity changed/);
    assert.deepEqual(reseedWritesToApply({ writes: [lot], docs: [fx("seller", { availableQuantity: 1 })], marker: FX.marker }), [lot],
      "an absent reservedQuantity counts as 0");
  });

  test("planReseed: a fractional courier balance (raw major units) is valid; a fractional pharmacy balance is not", () => {
    const state = stateOf(world());
    state.wallets.courier.available = 12.5;
    assert.equal(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" }).ok, true);
    state.wallets.buyer.available = 500_000.5;
    assert.equal(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" }).code, "RECETTE_FIXTURE_INVALID");
  });

  test("planReseed: a courier profile without role 'courier' → RECETTE_FIXTURE_INVALID (the real assign would refuse it)", () => {
    const state = stateOf(world());
    delete state.profiles.courier.role;
    assert.equal(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" }).code, "RECETTE_FIXTURE_INVALID");
  });

  test("planReseed: an unreadable lot expiration date → RECETTE_FIXTURE_INVALID, not silently accepted", () => {
    const state = stateOf(world());
    state.lots.seller.batch.expirationDate = "31/12/2026";
    assert.equal(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" }).code, "RECETTE_FIXTURE_INVALID");
    delete state.lots.seller.batch.expirationDate;
    assert.equal(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" }).ok, true, "an absent date is not refused");
  });

  test("applyReseedInTx (the transaction realDeps runs): reads in tx, updates only what the guard keeps", async () => {
    const docs = { "wallets/b": fixtureDoc("buyer", { available: 1000 }), "wallets/s": fixtureDoc("seller", { available: 900_000 }) };
    const ops = [];
    const db = { doc: (path) => ({ path }) };
    const tx = {
      get: async (ref) => { ops.push(`get ${ref.path}`); return { exists: ref.path in docs, data: () => docs[ref.path] }; },
      update: (ref, data) => { ops.push(`update ${ref.path} ${JSON.stringify(data)}`); },
    };
    const writes = ["b", "s"].map((x) => ({ path: `wallets/${x}`, role: x === "b" ? "buyer" : "seller",
      data: { available: 120000 }, onlyIfBelow: { available: 120000 } }));
    await applyReseedInTx({ tx, db, writes, marker: FX.marker });
    assert.deepEqual(ops, ["get wallets/b", "get wallets/s", `update wallets/b {"available":120000}`]);
    ops.length = 0;
    docs["wallets/b"] = { available: 0 };
    await assert.rejects(applyReseedInTx({ tx, db, writes, marker: FX.marker }), /no longer/);
    assert.equal(ops.some((o) => o.startsWith("update")), false, "nothing written when a target is not a fixture");
  });

  test("checkConservation still refuses a fee other than the reviewed one (second line behind the post-accept check)", () => {
    const snap = { wallets: {}, lots: {}, inventory: {} };
    assert.equal(checkConservation({ type: "purchase", fixtures: FX, fee: 25, before: snap, after: snap }).code, "RECETTE_FEE_CHANGED");
  });

  // Expected values computed by hand from the server formulas, not from the
  // simulator: completeExchangeDelivery.ts:549-550 (purchase, major units)
  // and acceptExchangeProposal.ts:368-373 (exchange, minor units).
  test("expectedWalletDeltas: purchase splits major units, exchange splits minor units", () => {
    // purchase 25: buyer floor(12.5)=12 → -(31+12)×100; seller 13 → (31-13)×100
    assert.deepEqual(expectedWalletDeltas("purchase", 25, 31, 2), { buyer: -4300, seller: 1800, courier: 25 });
    assert.deepEqual(expectedWalletDeltas("purchase", 20, 31, 2), { buyer: -4100, seller: 2100, courier: 20 });
    // exchange 25 GHS = 2500 minor → 1250 / 1250 → 12.50 GHS each, ×100
    assert.deepEqual(expectedWalletDeltas("exchange", 25, 0, 2), { buyer: -1250, seller: -1250, courier: 25 });
    // exchange 0.25 GHS = 25 minor → 12 / 13 minor
    assert.deepEqual(expectedWalletDeltas("exchange", 0.25, 0, 2), { buyer: -12, seller: -13, courier: 0.25 });
    // a zero-decimal currency: 25 → 12 / 13 major
    assert.deepEqual(expectedWalletDeltas("exchange", 25, 0, 0), { buyer: -1200, seller: -1300, courier: 25 });
  });

  test("planReseed: a low lot is reset only if nothing is reserved, and only while it stays low", () => {
    const state = stateOf(world());
    state.lots.seller.availableQuantity = 1;
    const plan = planReseed({ state, fixtures: FX, nowMs: NOW, stage: "stock" });
    assert.deepEqual(plan.writes, [{ path: `pharmacy_inventory/${FX.lots.seller}`, role: "seller",
      data: { availableQuantity: 50, totalQuantity: 50 }, expect: { reservedQuantity: 0 }, onlyIfBelow: { availableQuantity: 5 } }]);
    assert.deepEqual(planReseed({ state, fixtures: FX, nowMs: NOW, stage: "accounts" }).writes, [],
      "the accounts stage never touches stock");
  });
});

describe("L5 recette — refusals of the trades themselves", () => {
  test("no verified expand proof of this SHA → RECETTE_WITHOUT_EXPAND, nobody signed in", async () => {
    const w = world();
    assert.equal((await refused(w, { status: "verified", gitSha: "b".repeat(40) })).code, "RECETTE_WITHOUT_EXPAND");
    assert.deepEqual(w.calls, []);
  });

  test("a sign-in failure → RECETTE_SIGN_IN_FAILED, no callable", async () => {
    const w = world((x) => { x.signInFails = "courier"; });
    assert.equal((await refused(w)).code, "RECETTE_SIGN_IN_FAILED");
    assert.equal(w.calls.some((c) => !c.startsWith("signIn")), false);
  });

  test("a failing read is a controlled refusal (RECETTE_READ_FAILED), not a crash", async () => {
    const w = world();
    const broken = { ...io(w), inFlight: async () => { throw new Error("UNAVAILABLE"); } };
    let refusal;
    try { await runRecette({ profile, sha: SHA, proof, io: broken, say: () => {}, fail }); }
    catch (e) { refusal = e; }
    assert.ok(refusal instanceof Refusal, "a refusal, not a raw error");
    assert.equal(refusal.code, "RECETTE_READ_FAILED");
    assert.equal(tradeCalls(w).length, 0);
  });

  test("a receipt of an earlier run of this SHA does not survive a failed run", async () => {
    const w = world((x) => { x.receipt = { gitSha: SHA, completedAt: "earlier" }; x.fees.purchase = 25; });
    assert.equal((await refused(w)).code, "RECETTE_FEE_CHANGED");
    assert.equal(w.receipt, null);
    assert.equal(w.cleared, 1);
  });

  test("courier fee differing from the reviewed one → RECETTE_FEE_CHANGED right after acceptance, before any capture; the next run does not settle it either", async () => {
    const w = world((x) => { x.fees.purchase = 25; });
    assert.equal((await refused(w)).code, "RECETTE_FEE_CHANGED");
    assert.equal(w.receipt, null);
    assert.equal(w.calls.some((c) => c.startsWith("assignCourierToDelivery") || c.startsWith("sandboxDeliveryAdvance")), false);
    assert.equal(w.wallets.courier.available, 0, "no fee was paid");
    const again = await refused(w);
    assert.equal(again.code, "RECETTE_FEE_CHANGED");
    assert.equal(w.calls.some((c) => c.startsWith("sandboxDeliveryAdvance")), false);
  });

  test("a withdrawal of the seller lot that fails → RECETTE_PUBLICATION_FAILED, no receipt", async () => {
    const w = world();
    const broken = { ...io(w), unpublishLot: async () => { throw new Error("PERMISSION_DENIED"); } };
    let refusal;
    try { await runRecette({ profile, sha: SHA, proof, io: broken, say: () => {}, fail }); } catch (e) { refusal = e; }
    assert.equal(refusal?.code, "RECETTE_PUBLICATION_FAILED");
    assert.equal(w.receipt, null);
  });

  test("a settlement that leaves funds held → RECETTE_WALLET_DELTA", async () => {
    const w = world((x) => { x.leakSellerHold = true; });
    assert.equal((await refused(w)).code, "RECETTE_WALLET_DELTA");
    assert.equal(w.receipt, null);
  });

  test("a purchase settlement that leaves the buyer's deducted funds → RECETTE_WALLET_DELTA, although every available balance moved as expected", async () => {
    const w = world((x) => { x.leakDeducted = true; });
    assert.equal((await refused(w)).code, "RECETTE_WALLET_DELTA");
    assert.equal(w.wallets.buyer.available, 500_000 - 4100, "precondition: available moved exactly as expected");
    assert.equal(w.receipt, null);
  });

  test("a settlement that delivers no received lot → RECETTE_RECEIVED_LOT", async () => {
    const w = world((x) => { x.skipReceivedLots = true; });
    assert.equal((await refused(w)).code, "RECETTE_RECEIVED_LOT");
    assert.equal(w.receipt, null);
  });

  test("a publication that does not persist → RECETTE_PUBLICATION_FAILED, no trade", async () => {
    const w = world((x) => { x.publishBroken = true; });
    assert.equal((await refused(w)).code, "RECETTE_PUBLICATION_FAILED");
    assert.equal(tradeCalls(w).length, 0);
  });

  test("recette passwords are redacted by value from anything printed (GHA-08)", () => {
    const env = { PHARMAPP_RECETTE_SELLER_PASSWORD: "s3cret-Seller!", PHARMAPP_RECETTE_SELLER_EMAIL: "x@example.test", OTHER: "s3cret-Other" };
    const out = redactSecrets("login failed for s3cret-Seller! (s3cret-Other)", recettePasswords(env));
    assert.equal(out.includes("s3cret-Seller!"), false);
    assert.ok(out.includes("[REDACTED_PASSWORD]"));
    assert.ok(out.includes("s3cret-Other"), "only the recette passwords are targeted");
  });

  test("an exchange settled at the outbound receipt → RECETTE_EARLY_SETTLEMENT, no receipt", async () => {
    const w = world((x) => { x.settleAtOutbound = true; });
    assert.equal((await refused(w)).code, "RECETTE_EARLY_SETTLEMENT");
    assert.equal(w.receipt, null);
  });
});

describe("REQ-3-RECETTE-04 / P15 — refusal before any business write (v3.4)", () => {
  // Each scenario sits on a world that DOES need account writes (a buyer too
  // poor for its fee share, an inactive courier), and each has a control: the
  // same world without the refusal cause runs to the end and writes the
  // accounts. Without the control, "nothing written" could merely mean
  // "nothing needed writing": the three RECETTE_FOREIGN_INFLIGHT tests that
  // stood in the describes above passed that way (staging run #9 wrote the
  // buyer wallet, 84900 → 120000, before refusing) and are replaced here.
  const needsAccountWrites = (x) => { x.wallets.buyer.available = 0; x.profiles.courier.isActive = false; };
  const ACCOUNT_WRITES = [`wallets/${U.buyer}`, `couriers/${U.courier}`];
  const foreignProposal = (from, to) => (x) => x.proposals.set("foreign", { id: "foreign", status: "pending",
    fromPharmacyId: from, toPharmacyId: to, details: { type: "purchase" } });
  // Two repairs pending: a cancel and a roll-forward, so the pre-check also
  // has to come before the cancel callable.
  const twoRepairs = (x) => { interrupted("exchange", -1)(x); interrupted("purchase", 3)(x); };
  const CASES = [
    { name: "pending proposal from a non-fixture pharmacy to the seller", code: "RECETTE_FOREIGN_INFLIGHT",
      cause: foreignProposal("someone-else", U.seller), base: needsAccountWrites },
    { name: "pending proposal from the buyer to a non-fixture pharmacy", code: "RECETTE_FOREIGN_INFLIGHT",
      cause: foreignProposal(U.buyer, "someone-else"), base: needsAccountWrites },
    { name: "open delivery of the fixture courier without a fixture proposal", code: "RECETTE_FOREIGN_INFLIGHT",
      cause: (x) => x.deliveries.set("orphan", { id: "orphan", status: "picked_up", courierId: U.courier }), base: needsAccountWrites },
    { name: "open delivery from a fixture pharmacy, other courier, no fixture proposal", code: "RECETTE_FOREIGN_INFLIGHT",
      cause: (x) => x.deliveries.set("orphan", { id: "orphan", status: "pending", courierId: "someone-else", fromPharmacyId: U.seller }),
      base: needsAccountWrites },
    { name: "accepted fixture trade whose delivery has a non-fixture courier", code: "RECETTE_FOREIGN_INFLIGHT",
      cause: (x) => { [...x.deliveries.values()][0].courierId = "someone-else"; },
      base: (x) => { interrupted("purchase", 0)(x); needsAccountWrites(x); }, causeAfterBase: true },
    { name: "accepted fixture trade whose delivery does not link back", code: "RECETTE_INCONSISTENT",
      cause: (x) => { [...x.deliveries.values()][0].proposalId = "other"; },
      base: (x) => { interrupted("purchase", 0)(x); needsAccountWrites(x); }, causeAfterBase: true },
    { name: "accepted fixture trade whose delivery is cancelled", code: "RECETTE_INCONSISTENT",
      cause: (x) => { [...x.deliveries.values()][0].status = "cancelled"; },
      base: (x) => { interrupted("purchase", 0)(x); needsAccountWrites(x); }, causeAfterBase: true },
    { name: "accepted fixture trade at a fee nobody reviewed, a pending fixture trade beside it", code: "RECETTE_FEE_CHANGED",
      cause: (x) => { x.fees.purchase = 25; }, base: (x) => { twoRepairs(x); needsAccountWrites(x); } },
    // Not one of the three cases the contract names: any classification
    // refusal now comes before the writes, this one included.
    { name: "accepted fixture trade of an unknown type", code: "RECETTE_REPAIR_UNSUPPORTED",
      cause: (x) => { [...x.proposals.values()][0].details.type = "swap"; },
      base: (x) => { interrupted("purchase", 0)(x); needsAccountWrites(x); }, causeAfterBase: true },
  ];
  const build = (c, withCause) => world((x) => {
    if (withCause && !c.causeAfterBase) c.cause(x);
    c.base(x);
    if (withCause && c.causeAfterBase) c.cause(x);
  });

  for (const c of CASES) {
    test(`${c.name} → ${c.code} before any write; control without the cause writes the accounts`, async () => {
      const control = build(c, false);
      await run(control);
      assert.deepEqual(ACCOUNT_WRITES.filter((p) => !control.writes.includes(p)), [], "control: this world needs account writes");
      assert.notEqual(control.receipt, null, "control: the recette runs to the end");

      const w = build(c, true);
      assert.equal((await refused(w)).code, c.code);
      assert.deepEqual(w.calls, SIGN_INS, "nothing but the sign-ins: no reseed, no callable");
      assert.equal(w.reseedCalls, 0, "the reseed was never invoked");
      assert.deepEqual(w.writes, []);
      assert.equal(w.progress.some((s) => s.startsWith("accounts:")), false);
      assert.equal(w.cleared, 1, "the previous receipt is still cleared first");
    });
  }

  test("residual: a foreign proposal appearing between the two reads is refused by the second read, after the account writes, before the cancel", async () => {
    // A pending fixture exchange gives the repair a cancel to make: if the
    // repair ran on the pre-check's plan instead of a second read, that
    // cancel would be called before a later read refused (review P15, MINEUR 1).
    const w = world((x) => {
      interrupted("exchange", -1)(x);
      needsAccountWrites(x);
      x.beforeReseed = foreignProposal("someone-else", U.seller);
    });
    assert.equal((await refused(w)).code, "RECETTE_FOREIGN_INFLIGHT");
    assert.deepEqual([...w.writes].sort(), [...ACCOUNT_WRITES].sort(), "the accounts were written before the second read");
    assert.deepEqual(w.calls.filter((c) => !c.startsWith("reseed ")), SIGN_INS, "no callable, the cancel included");
    assert.ok(w.progress.includes("pre-check before any write: 1 to cancel, 0 to complete"), "the first read passed");
  });

  test("residual: an accepted trade at an unreviewed fee appearing between the two reads is refused before any callable, the cancel included", async () => {
    // The courier write is needed (inactive courier); the hook runs inside
    // the reseed, after the pre-check passed on an idle world.
    const w = world((x) => {
      x.profiles.courier.isActive = false;
      x.beforeReseed = (y) => { interrupted("exchange", -1)(y); y.fees.purchase = 25; interrupted("purchase", 0)(y); };
    });
    assert.equal((await refused(w)).code, "RECETTE_FEE_CHANGED");
    assert.deepEqual(w.writes, [`couriers/${U.courier}`]);
    assert.deepEqual(w.calls.filter((c) => !c.startsWith("reseed ")), SIGN_INS, "no cancel, no assign, no sandbox action");
    assert.ok(w.progress.includes("pre-check before any write: 0 to cancel, 0 to complete"));
  });

  test("order: sign-ins, pre-check read and checkpoint, then the accounts reseed, then the second read and the repair", async () => {
    const w = world((x) => { twoRepairs(x); needsAccountWrites(x); });
    const base = io(w);
    const log = [];
    const traced = { ...base,
      signIn: async (role) => { log.push(`signIn ${role}`); return base.signIn(role); },
      inFlight: async () => { log.push("inFlight"); return base.inFlight(); },
      reseed: async (writes) => { log.push("reseed"); return base.reseed(writes); },
      call: async (name, token, data) => { log.push(name); return base.call(name, token, data); },
      progress: async (data) => { log.push(`checkpoint ${data.step}`); return base.progress(data); },
    };
    await runRecette({ profile, sha: SHA, proof, io: traced, say: () => {}, fail });
    assert.deepEqual(log.slice(0, 10), [...SIGN_INS, "checkpoint three fixture accounts signed in",
      "inFlight", "checkpoint pre-check before any write: 1 to cancel, 1 to complete",
      "reseed", "checkpoint accounts: 2 fixture writes", "inFlight", "cancelExchangeProposal"]);
  });
});

describe("L5 recette — pure planning", () => {
  test("remainingActions starts exactly after the current phase", () => {
    assert.deepEqual(remainingActions({ type: "purchase", delivery: { status: "accepted" } }).actions,
      ["start_pickup", "confirm_pickup", "start_delivery", "confirm_delivered"]);
    assert.deepEqual(remainingActions({ type: "purchase", delivery: { status: "picked_up" } }).actions,
      ["start_delivery", "confirm_delivered"]);
    assert.deepEqual(remainingActions({ type: "exchange", delivery: { status: "picked_up",
      sandboxJourney: { outboundPhase: "delivered", returnPhase: "awaiting_return" } } }).actions,
      ["start_return_pickup", "confirm_return_pickup", "start_return_delivery", "confirm_return_delivered"]);
    assert.deepEqual(remainingActions({ type: "exchange", delivery: { status: "picked_up",
      sandboxJourney: { outboundPhase: "delivered", returnPhase: "return_picked_up" } } }).actions,
      ["start_return_delivery", "confirm_return_delivered"]);
    assert.equal(remainingActions({ type: "swap", delivery: {} }).code, "RECETTE_REPAIR_UNSUPPORTED");
  });

  test("classifyInFlight refuses an accepted proposal whose delivery does not link back", () => {
    const v = classifyInFlight({ uids: U,
      proposals: [{ id: "p", status: "accepted", fromPharmacyId: U.buyer, toPharmacyId: U.seller, deliveryId: "d", details: { type: "purchase" } }],
      deliveries: [{ id: "d", proposalId: "other", status: "pending" }] });
    assert.equal(v.code, "RECETTE_INCONSISTENT");
  });
});
