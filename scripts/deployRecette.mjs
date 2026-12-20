/**
 * deployRecette — the staging `recette` phase (step-3 contract, lot L5,
 * REQ-3-RECETTE-01/02, and REQ-3-RECETTE-04 since v3.4).
 *
 * Order, each step refusing before the next:
 *   0. clear the receipt of an earlier run: only a run that completes
 *      leaves one, so a failed run of the same SHA blocks `contract`;
 *   1. sign the three fixture accounts in (UID must equal the profile's);
 *   1b. PRE-CHECK, read-only (REQ-3-RECETTE-04, v3.4): classify what is in
 *      flight as the repair would, and check the fee of every accepted
 *      trade; any refusal here comes before any business write;
 *   2. RESEED the accounts the repair depends on (Admin writes bounded to
 *      documents carrying the fixture marker): courier availability,
 *      subscription renewal, pharmacy wallet top-up of `available`;
 *   3. REPAIR what an interrupted recette left in flight, through the real
 *      callables only: a pending fixture proposal is cancelled by its
 *      proposer; an accepted one is driven to completion (settled, never
 *      undone) by the fixture courier. Anything in flight that involves a
 *      non-fixture account, or a state the journey cannot continue, BLOCKS
 *      instead of being modified;
 *   3b. RESEED the stock: a fixture lot too low is reset. Funds held or
 *      deducted, or stock reserved, after repair block;
 *   4. publish the seller lot, run a sale, then a round-trip exchange: the
 *      courier fee is checked right after acceptance (before any money is
 *      captured), wallet and stock deltas after each settlement; then
 *      unpublish the seller lot, so that no third party can leave a
 *      proposal on it that blocks the next recette;
 *   5. write the receipt into the staging proof document, where `contract`
 *      reads it.
 * Progress checkpoints are written to the same document after every step.
 *
 * No wallet balance is ever moved by an Admin write except the top-up in 2;
 * holds are released only by the callables that took them.
 */

const refuse = (code, message) => ({ ok: false, code, message });
const ok = (extra = {}) => ({ ok: true, ...extra });

export const ROLES = Object.freeze(["seller", "buyer", "courier"]);

/** The sandbox journey, in order: [action, phase reached]. */
export const JOURNEY = Object.freeze([
  ["start_pickup", "en_route_to_pickup"],
  ["confirm_pickup", "picked_up"],
  ["start_delivery", "en_route_to_dropoff"],
  ["confirm_delivered", "delivered"],
  ["start_return_pickup", "en_route_to_return_pickup"],
  ["confirm_return_pickup", "return_picked_up"],
  ["start_return_delivery", "en_route_to_return_dropoff"],
  ["confirm_return_delivered", "return_delivered"],
]);
const PURCHASE_STEPS = 4;
const TERMINAL_DELIVERY = new Set(["delivered", "failed", "cancelled", "completed"]);

/** Mirrors sandboxDeliveryAdvance.outboundFromStatus. */
function outboundFromStatus(status) {
  if (status === "picked_up" || status === "in_transit") return "picked_up";
  if (status === "delivered" || status === "completed") return "delivered";
  return "assigned";
}

/**
 * The sandbox actions still needed to settle an accepted delivery, from its
 * real state. Each action of sandboxDeliveryAdvance demands one exact prior
 * phase, so the list must start exactly where the delivery stands.
 */
export function remainingActions({ type, delivery }) {
  if (type !== "purchase" && type !== "exchange") {
    return refuse("RECETTE_REPAIR_UNSUPPORTED", `Unknown proposal type '${type}'.`);
  }
  const steps = type === "exchange" ? JOURNEY.length : PURCHASE_STEPS;
  const journey = delivery?.sandboxJourney;
  const outbound = journey?.outboundPhase ?? outboundFromStatus(delivery?.status ?? "");
  let position = outbound === "assigned" ? -1 : JOURNEY.findIndex(([, phase]) => phase === outbound);
  if (position < 0 && outbound !== "assigned") {
    return refuse("RECETTE_REPAIR_UNSUPPORTED", `Unknown outbound phase '${outbound}'.`);
  }
  const returnPhase = journey?.returnPhase;
  if (type === "exchange" && outbound === "delivered" && returnPhase && returnPhase !== "not_required") {
    if (returnPhase !== "awaiting_return") {
      position = JOURNEY.findIndex(([, phase]) => phase === returnPhase);
      if (position < 0) return refuse("RECETTE_REPAIR_UNSUPPORTED", `Unknown return phase '${returnPhase}'.`);
    }
  }
  const actions = JOURNEY.slice(position + 1, steps).map(([action]) => action);
  // Journey complete but not settled: the last action settles and is safe to
  // repeat (exactly-once by completeDeliveryCore's status guard).
  if (actions.length === 0 && delivery?.status !== "delivered") actions.push(JOURNEY[steps - 1][0]);
  return ok({ actions });
}

/**
 * Sorts what is in flight around the fixture accounts. `proposals` are every
 * proposal naming a fixture pharmacy as either party; `deliveries` every
 * delivery naming the fixture courier, plus those linked to the proposals.
 */
export function classifyInFlight({ proposals, deliveries, uids }) {
  const pharmacies = new Set([uids.seller, uids.buyer]);
  const roleOf = Object.fromEntries(ROLES.map((role) => [uids[role], role]));
  const byId = new Map(deliveries.map((d) => [d.id, d]));
  const cancel = [];
  const rollForward = [];
  const covered = new Set();
  for (const p of proposals) {
    if (p.status !== "pending" && p.status !== "accepted") continue;
    if (!pharmacies.has(p.fromPharmacyId) || !pharmacies.has(p.toPharmacyId)) {
      return refuse("RECETTE_FOREIGN_INFLIGHT", `Proposal ${p.id} (${p.status}) involves a non-fixture pharmacy; repair it by hand.`);
    }
    if (p.status === "pending") {
      cancel.push({ proposalId: p.id, role: roleOf[p.fromPharmacyId] });
      continue;
    }
    const delivery = typeof p.deliveryId === "string" ? byId.get(p.deliveryId) : undefined;
    if (!delivery || delivery.proposalId !== p.id) {
      return refuse("RECETTE_INCONSISTENT", `Accepted proposal ${p.id} has no delivery linked back to it.`);
    }
    if (delivery.courierId && delivery.courierId !== uids.courier) {
      return refuse("RECETTE_FOREIGN_INFLIGHT", `Delivery ${delivery.id} is assigned to a non-fixture courier.`);
    }
    if (TERMINAL_DELIVERY.has(delivery.status) && delivery.status !== "delivered") {
      return refuse("RECETTE_INCONSISTENT", `Proposal ${p.id} is accepted but its delivery is '${delivery.status}'.`);
    }
    const plan = remainingActions({ type: p.details?.type, delivery });
    if (!plan.ok) return plan;
    rollForward.push({ proposalId: p.id, deliveryId: delivery.id, type: p.details.type, courierFee: delivery.courierFee,
      assign: !delivery.courierId, actions: plan.actions });
    covered.add(delivery.id);
  }
  for (const d of deliveries) {
    if (covered.has(d.id) || TERMINAL_DELIVERY.has(d.status)) continue;
    if (d.courierId === uids.courier || pharmacies.has(d.fromPharmacyId) || pharmacies.has(d.toPharmacyId)) {
      return refuse("RECETTE_FOREIGN_INFLIGHT", `Delivery ${d.id} (${d.status}) is open without an accepted fixture proposal; repair it by hand.`);
    }
  }
  return ok({ cancel, rollForward });
}

/**
 * Nothing is driven forward at a fee nobody reviewed: settling an accepted
 * trade captures its courier fee. Applied to the roll-forward list of a
 * classification, before any write that depends on it.
 */
export function checkReviewedFees({ rollForward, fixtures }) {
  for (const item of rollForward) {
    if (item.courierFee !== fixtures.courierFees[item.type]) {
      return refuse("RECETTE_FEE_CHANGED", `Accepted ${item.type} ${item.proposalId} carries courier fee ${item.courierFee}, not the reviewed ${fixtures.courierFees[item.type]}; review the city fee (or settle it by hand), then rerun.`);
    }
  }
  return ok();
}

const millis = (v) => v?.toMillis?.() ?? (v instanceof Date ? v.getTime() : (typeof v === "string" ? Date.parse(v) : NaN));

/**
 * Admin writes of the reseed, in two stages (architect review L5, m1):
 *
 *   "accounts" BEFORE the repair: what the callables of the repair itself
 *     need and that moves neither held funds nor reserved stock — courier
 *     active/available, subscription renewal, pharmacy wallet top-up of
 *     `available` (a settlement takes the buyer's fee share from there).
 *   "stock" AFTER the repair: refuses if funds are still held or deducted, or
 *     stock still reserved; resets a fixture lot that is too low.
 *
 * Every target must carry the fixture marker and role. A write may carry
 * `expect` (field equalities) and `onlyIfBelow` (field < value): the
 * transaction re-checks both, and skips an `onlyIfBelow` write whose field
 * rose meanwhile, so a top-up never overwrites a credit made in between.
 */
export function planReseed({ state, fixtures, nowMs, stage }) {
  if (stage !== "accounts" && stage !== "stock") throw new TypeError(`planReseed: unknown stage ${stage}`);
  const { marker, uids, lots } = fixtures;
  const writes = [];
  const owned = (path, data, role) => data && data.demoFixture === marker && data.demoRole === role
    ? null : refuse("RECETTE_FIXTURE_MISSING", `${path} is absent or not a '${marker}' ${role} fixture.`);
  for (const role of ROLES) {
    const profilePath = `${role === "courier" ? "couriers" : "pharmacies"}/${uids[role]}`;
    const walletPath = `wallets/${uids[role]}`;
    for (const [path, data] of [[`users/${uids[role]}`, state.users[role]], [profilePath, state.profiles[role]], [walletPath, state.wallets[role]]]) {
      const bad = owned(path, data, role);
      if (bad) return bad;
    }
    const wallet = state.wallets[role];
    // Pharmacy wallets store major x 100 (integers); the courier wallet stores
    // raw major units and may legitimately be fractional.
    const amountOk = role === "courier" ? Number.isFinite(wallet.available) : Number.isSafeInteger(wallet.available);
    if (wallet.currency !== fixtures.currency || !amountOk || wallet.available < 0) {
      return refuse("RECETTE_FIXTURE_INVALID", `${walletPath} is not a valid ${fixtures.currency} wallet.`);
    }
    if (stage === "stock" && ((wallet.held ?? 0) !== 0 || (wallet.deducted ?? 0) !== 0)) {
      return refuse("RECETTE_FUNDS_HELD", `${walletPath} still holds or has deducted funds after repair; inspect by hand.`);
    }
    const profile = state.profiles[role];
    if (role === "courier") {
      // assignCourierToDelivery requires role "courier" and isActive.
      if (profile.role !== "courier") return refuse("RECETTE_FIXTURE_INVALID", `${profilePath} is not a courier profile.`);
      if (stage === "accounts" && (profile.isActive !== true || profile.isAvailable !== true)) {
        writes.push({ path: profilePath, role, data: { isActive: true, isAvailable: true } });
      }
      continue;
    }
    const lotPath = `pharmacy_inventory/${lots[role]}`;
    const lot = state.lots[role];
    const bad = owned(lotPath, lot, role);
    if (bad) return bad;
    if (lot.pharmacyId !== uids[role] || lot.medicineId !== fixtures.medicines[role]) {
      return refuse("RECETTE_FIXTURE_INVALID", `${lotPath} changed owner or medicine.`);
    }
    // createExchangeProposal refuses an expired lot; the batch is fixture
    // data that the recette does not rewrite.
    const rawExpiry = lot.batch?.expirationDate;
    const expiry = millis(rawExpiry);
    if (rawExpiry !== undefined && rawExpiry !== null && !Number.isFinite(expiry)) {
      return refuse("RECETTE_FIXTURE_INVALID", `${lotPath} has an unreadable expiration date.`);
    }
    if (Number.isFinite(expiry) && expiry < nowMs + 30 * 86_400_000) {
      return refuse("RECETTE_FIXTURE_EXPIRED", `${lotPath} expires within 30 days; reseed the fixture lot by hand.`);
    }
    if (stage === "accounts") {
      if (wallet.available < fixtures.minWalletUnits) {
        writes.push({ path: walletPath, role, data: { available: fixtures.minWalletUnits },
          onlyIfBelow: { available: fixtures.minWalletUnits } });
      }
      const end = millis(profile.subscriptionEndDate);
      if (profile.subscriptionStatus !== "active" || profile.hasActiveSubscription !== true ||
          !Number.isFinite(end) || end < nowMs + 7 * 86_400_000) {
        writes.push({ path: profilePath, role, data: {
          hasActiveSubscription: true, subscriptionStatus: "active", subscriptionPlan: "basic",
          subscriptionStartDate: new Date(nowMs), subscriptionEndDate: new Date(nowMs + 30 * 86_400_000),
        } });
      }
      continue;
    }
    if ((lot.reservedQuantity ?? 0) !== 0) {
      return refuse("RECETTE_STOCK_RESERVED", `${lotPath} still has reserved stock after repair; inspect by hand.`);
    }
    if (!Number.isSafeInteger(lot.availableQuantity) || lot.availableQuantity < fixtures.lotNeeds[role]) {
      const stock = fixtures.lotStock[role];
      writes.push({ path: lotPath, role, data: { availableQuantity: stock, totalQuantity: stock },
        expect: { reservedQuantity: 0 }, onlyIfBelow: { availableQuantity: fixtures.lotNeeds[role] } });
    }
  }
  return ok({ writes });
}

/**
 * The guard of the reseed transaction, applied to the documents read INSIDE
 * it (`docs[i]` for `writes[i]`, null when absent). Throws if a target is no
 * longer a fixture of the write's role or an `expect` field changed; returns
 * the writes to apply, skipping an `onlyIfBelow` write whose field rose
 * meanwhile (a credit or a restock made between plan and transaction).
 */
/**
 * The reseed transaction itself: reads every target in `tx`, applies the
 * guard, updates what passes. `db.doc(path)` and `tx.get/update` are the
 * Firestore Admin API; injected so the wiring is testable.
 */
export async function applyReseedInTx({ tx, db, writes, marker }) {
  const snaps = await Promise.all(writes.map((w) => tx.get(db.doc(w.path))));
  const docs = snaps.map((snap) => (snap.exists ? snap.data() : null));
  const apply = reseedWritesToApply({ writes, docs, marker });
  for (const w of apply) tx.update(db.doc(w.path), w.data);
  return apply;
}

export function reseedWritesToApply({ writes, docs, marker }) {
  const apply = [];
  writes.forEach((w, i) => {
    const d = docs[i];
    if (!d || d.demoFixture !== marker || d.demoRole !== w.role) throw new Error(`${w.path} is no longer a '${marker}' fixture.`);
    for (const [k, v] of Object.entries(w.expect ?? {})) {
      if ((d[k] ?? 0) !== v) throw new Error(`${w.path}.${k} changed before the reseed.`);
    }
    if (Object.entries(w.onlyIfBelow ?? {}).every(([k, v]) => (d[k] ?? 0) < v)) apply.push(w);
  });
  return apply;
}

/**
 * Expected wallet deltas (wallet units) of one trade. Pharmacy wallets store
 * major × 100. The fee split mirrors the server, which differs by type:
 *   purchase — completeExchangeDelivery splits MAJOR units: the buyer pays
 *     floor(fee / 2), the seller the rest;
 *   exchange — acceptExchangeProposal splits MINOR units (currency decimals):
 *     floor(feeMinor / 2) for the buyer, the rest for the seller; settlement
 *     releases those holds.
 */
export function expectedWalletDeltas(type, fee, totalPrice, decimals) {
  if (type === "exchange") {
    const scale = 10 ** decimals;
    const feeMinor = Math.round(fee * scale);
    const toUnits = (minor) => Math.round((minor / scale) * 100);
    const buyerMinor = Math.floor(feeMinor / 2);
    return { buyer: -toUnits(buyerMinor), seller: -toUnits(feeMinor - buyerMinor), courier: fee };
  }
  const halfBuyer = Math.floor(fee / 2);
  const halfSeller = fee - halfBuyer;
  return { buyer: -(totalPrice + halfBuyer) * 100, seller: (totalPrice - halfSeller) * 100, courier: fee };
}

/** Wallets and fixture lots unchanged except by the trade's own effect. */
export function checkConservation({ type, fixtures, fee, before, after }) {
  const t = fixtures.trades[type];
  if (fee !== fixtures.courierFees[type]) {
    return refuse("RECETTE_FEE_CHANGED", `${type}: courier fee ${fee} differs from the reviewed ${fixtures.courierFees[type]}.`);
  }
  const deltas = expectedWalletDeltas(type, fee, t.totalPrice ?? 0, fixtures.currencyDecimals);
  for (const role of ROLES) {
    const a = before.wallets[role], b = after.wallets[role];
    if (b?.currency !== fixtures.currency || b.available - a.available !== deltas[role] ||
        (b.held ?? 0) !== (a.held ?? 0) || (b.deducted ?? 0) !== (a.deducted ?? 0)) {
      return refuse("RECETTE_WALLET_DELTA", `${type}: ${role} wallet delta or holds differ from the expected trade effect.`);
    }
  }
  const sold = t.quantity;
  const given = type === "exchange" ? t.exchangeQuantity : 0;
  const s0 = before.lots.seller, s1 = after.lots.seller, b0 = before.lots.buyer, b1 = after.lots.buyer;
  if (s1.availableQuantity !== s0.availableQuantity - sold || (s1.reservedQuantity ?? 0) !== (s0.reservedQuantity ?? 0) ||
      b1.availableQuantity !== b0.availableQuantity - given || (b1.reservedQuantity ?? 0) !== (b0.reservedQuantity ?? 0)) {
    return refuse("RECETTE_STOCK_DELTA", `${type}: source lot quantities or reservations differ.`);
  }
  const received = [["buyer", fixtures.medicines.seller, sold, s0.batch?.lotNumber]];
  if (type === "exchange") received.push(["seller", fixtures.medicines.buyer, given, b0.batch?.lotNumber]);
  for (const [role, medicineId, quantity, lotNumber] of received) {
    const fresh = after.inventory[role].filter((item) => !before.inventory[role].some((old) => old.id === item.id) &&
      item.medicineId === medicineId && item.availableQuantity === quantity &&
      item.batch?.lotNumber === lotNumber && item.availabilitySettings?.availableForExchange === false);
    if (fresh.length !== 1) return refuse("RECETTE_RECEIVED_LOT", `${type}: ${role} received lot missing or duplicated.`);
  }
  return ok();
}

/**
 * Runs the recette. `io` is the only door to the outside (injected, so every
 * refusal is testable without a project). `fail` throws a refusal.
 */
export async function runRecette({ profile, sha, proof, io, say, fail }) {
  const fixtures = profile.recette;
  const must = (v) => (v.ok ? v : fail(v));
  const { uids, lots } = fixtures;
  let progress = { gitSha: sha, startedAt: new Date(io.now()).toISOString(), step: "start" };
  async function checkpoint(step, extra = {}) {
    progress = { ...progress, ...extra, step, at: new Date(io.now()).toISOString() };
    try { await io.progress(progress); }
    catch (e) { fail({ code: "RECETTE_CHECKPOINT_FAILED", message: `Checkpoint '${step}' could not be written: ${e.message}` }); }
    say(`  ✓ recette: ${step}`);
  }
  async function call(name, role, data) {
    try { return await io.call(name, tokens[role], data); }
    catch (e) { return fail({ code: "RECETTE_CALL_FAILED", message: `${name} as ${role}: ${e.message}` }); }
  }
  // A transient read error is a controlled refusal (the lock is released),
  // never a crash that keeps the lock (architect review L5, m3).
  async function read(label, fn) {
    try { return await fn(); }
    catch (e) { return fail({ code: "RECETTE_READ_FAILED", message: `${label}: ${e.message}` }); }
  }
  async function reseed(stage) {
    const plan = must(planReseed({ state: await read("fixtures", () => io.fixtureState()), fixtures, nowMs: io.now(), stage }));
    if (plan.writes.length) {
      try { await io.reseed(plan.writes); }
      catch (e) { fail({ code: "RECETTE_RESEED_FAILED", message: e.message }); }
    }
    const again = must(planReseed({ state: await read("fixtures", () => io.fixtureState()), fixtures, nowMs: io.now(), stage }));
    if (again.writes.length) fail({ code: "RECETTE_RESEED_FAILED", message: `Fixtures still need a ${stage} reseed after it.` });
    return plan.writes.length;
  }

  if (proof?.status !== "verified" || proof?.gitSha !== sha) {
    fail({ code: "RECETTE_WITHOUT_EXPAND", message: "Recette requires the verified expand proof of this SHA." });
  }

  // 0. The latest recette is the one that counts: a receipt of an earlier
  // run of the same SHA must not survive a run that fails (review L5, m2).
  try { await io.clearReceipt(); }
  catch (e) { fail({ code: "RECETTE_CHECKPOINT_FAILED", message: `Previous receipt could not be cleared: ${e.message}` }); }

  // 1. identities
  const tokens = {};
  for (const role of ROLES) {
    try { tokens[role] = await io.signIn(role); }
    catch (e) { fail({ code: "RECETTE_SIGN_IN_FAILED", message: `${role}: ${e.message}` }); }
  }
  await checkpoint("three fixture accounts signed in");

  // 1b. REQ-3-RECETTE-04 (v3.4): read what is in flight and refuse BEFORE
  // any business write — reseed, callable or Admin write. Same classification
  // and fee check as the repair below, nothing modified. Only the receipt
  // clearing above and the checkpoints (staging proof document) come first.
  const early = must(classifyInFlight({ ...(await read("in-flight", () => io.inFlight())), uids }));
  must(checkReviewedFees({ rollForward: early.rollForward, fixtures }));
  await checkpoint(`pre-check before any write: ${early.cancel.length} to cancel, ${early.rollForward.length} to complete`);

  // 2. accounts the repair depends on (no held funds, no stock touched)
  const accountWrites = await reseed("accounts");
  await checkpoint(`accounts: ${accountWrites} fixture writes`);

  // 3. repair: an interrupted trade is driven to completion, never undone.
  // Classified again: something may have appeared since the pre-check (the
  // residual window of REQ-3-RECETTE-04). The fee check comes before the
  // cancels, so a refusal here calls no callable either.
  const plan = must(classifyInFlight({ ...(await read("in-flight", () => io.inFlight())), uids }));
  must(checkReviewedFees({ rollForward: plan.rollForward, fixtures }));
  for (const item of plan.cancel) {
    await call("cancelExchangeProposal", item.role, { proposalId: item.proposalId, action: "cancel", reason: "recette repair" });
  }
  for (const item of plan.rollForward) {
    if (item.assign) await call("assignCourierToDelivery", "courier", { deliveryId: item.deliveryId });
    for (const action of item.actions) {
      await call("sandboxDeliveryAdvance", "courier", { deliveryId: item.deliveryId, action });
    }
    // Distinct from what follows: a trade that ended cancelled (a concurrent
    // termination) no longer shows as in flight, so only this sees it.
    const settled = await read("repaired proposal", () => io.read(`exchange_proposals/${item.proposalId}`));
    if (settled?.status !== "completed") {
      fail({ code: "RECETTE_REPAIR_NOT_SETTLED", message: `Proposal ${item.proposalId} is '${settled?.status}' after repair.` });
    }
  }
  const after = must(classifyInFlight({ ...(await read("in-flight", () => io.inFlight())), uids }));
  if (after.cancel.length || after.rollForward.length) {
    fail({ code: "RECETTE_REPAIR_INCOMPLETE", message: "Fixture trades are still in flight after repair." });
  }
  await checkpoint(`repair: ${plan.cancel.length} cancelled, ${plan.rollForward.length} completed`);

  // 3b. stock, and nothing held any more
  const stockWrites = await reseed("stock");
  await checkpoint(`stock: ${stockWrites} fixture writes`);

  // 4. trades
  try {
    await io.publishLot(tokens.seller, lots.seller);
    await io.readLotAsClient(tokens.buyer, lots.seller);
  } catch (e) { fail({ code: "RECETTE_PUBLICATION_FAILED", message: e.message }); }
  await checkpoint("seller lot published and readable by the buyer through client Rules");

  const ids = {};
  for (const type of ["purchase", "exchange"]) {
    const t = fixtures.trades[type];
    const before = await read("snapshot", () => io.snapshot());
    const details = type === "exchange"
      ? { type, quantity: t.quantity, exchangeMedicineId: fixtures.medicines.buyer,
          exchangeInventoryItemId: lots.buyer, exchangeQuantity: t.exchangeQuantity }
      : { type, quantity: t.quantity, pricePerUnit: t.pricePerUnit, totalPrice: t.totalPrice, currency: fixtures.currency };
    const created = await call("createExchangeProposal", "buyer", {
      inventoryItemId: lots.seller, fromPharmacyId: uids.buyer, toPharmacyId: uids.seller, details,
    });
    if (typeof created?.proposalId !== "string") fail({ code: "RECETTE_CALL_FAILED", message: `${type}: no proposal ID.` });
    ids[type] = created.proposalId;
    await checkpoint(`${type}: proposal created`, { [`${type}ProposalId`]: created.proposalId });
    const accepted = await call("acceptExchangeProposal", "seller", { proposalId: created.proposalId });
    if (typeof accepted?.deliveryId !== "string") fail({ code: "RECETTE_CALL_FAILED", message: `${type}: no delivery ID.` });
    await checkpoint(`${type}: accepted`, { [`${type}DeliveryId`]: accepted.deliveryId });
    // Before any money is captured: an accepted trade with a changed fee is
    // left for the next run's repair to settle (review L5 round 2, MINEUR 1).
    const pending = await read("delivery", () => io.read(`deliveries/${accepted.deliveryId}`));
    if (pending?.courierFee !== fixtures.courierFees[type]) {
      fail({ code: "RECETTE_FEE_CHANGED", message: `${type}: courier fee ${pending?.courierFee} differs from the reviewed ${fixtures.courierFees[type]}; review the city fee, then rerun.` });
    }
    await call("assignCourierToDelivery", "courier", { deliveryId: accepted.deliveryId });
    const steps = type === "exchange" ? JOURNEY.length : PURCHASE_STEPS;
    for (const [action] of JOURNEY.slice(0, steps)) {
      await call("sandboxDeliveryAdvance", "courier", { deliveryId: accepted.deliveryId, action });
      if (type === "exchange" && action === "confirm_delivered") {
        const mid = await read("delivery", () => io.read(`deliveries/${accepted.deliveryId}`));
        if (mid?.status === "delivered" || mid?.stockTransit?.outbound?.state !== "received_pending") {
          fail({ code: "RECETTE_EARLY_SETTLEMENT", message: "exchange: settled before the reciprocal receipt." });
        }
      }
    }
    await checkpoint(`${type}: delivered`);
    const delivery = await read("delivery", () => io.read(`deliveries/${accepted.deliveryId}`));
    const afterTrade = await read("snapshot", () => io.snapshot());
    must(checkConservation({ type, fixtures, fee: delivery?.courierFee, before, after: afterTrade }));
    await checkpoint(`${type}: wallet and stock deltas verified`);
  }

  try { await io.unpublishLot(tokens.seller, lots.seller); }
  catch (e) { fail({ code: "RECETTE_PUBLICATION_FAILED", message: `Trades done, seller lot not unpublished: ${e.message}` }); }
  await checkpoint("seller lot unpublished");

  // 5. receipt
  const receipt = { gitSha: sha, saleProposalId: ids.purchase, exchangeProposalId: ids.exchange,
    completedAt: new Date(io.now()).toISOString() };
  try { await io.receipt(receipt); }
  catch (e) { fail({ code: "RECETTE_RECEIPT_WRITE_FAILED", message: `Trades done, receipt not written: ${e.message}` }); }
  say("  ✓ recette receipt recorded in the staging proof document");
  return receipt;
}
