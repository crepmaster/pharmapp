/**
 * L5 — test support (not a test file): an in-memory staging world whose
 * callables follow the REAL fund and stock model of functions/src (verified
 * in createExchangeProposal / acceptExchangeProposal / completeDeliveryCore):
 *
 *   purchase: buyer available→held at CREATE, held→deducted at ACCEPT, no
 *     seller hold; at settlement the buyer's deducted is consumed, its fee
 *     share is taken from `available` (refused if too low), the seller is
 *     credited total − fee share.
 *   exchange: the buyer's offered lot is reserved at CREATE (the seller lot
 *     must be published), the seller lot is reserved and both fee shares are
 *     held at ACCEPT; settlement releases reservations and holds.
 *
 * Lots are addressed by their ID (owner, medicine, publication and expiry
 * checked; a sale is refused on a lot explicitly unpublished, an exchange on
 * a lot not published), every sandbox action demands its exact prior phase,
 * and only an active profile with role "courier" may be assigned
 * (assignCourierToDelivery; `isAvailable` is not read there). The courier
 * fee of a purchase is split floor(fee/2) buyer, the rest seller, in MAJOR
 * units (completeExchangeDelivery); that of an exchange in MINOR units of
 * GHS (2 decimals, acceptExchangeProposal). A repair that replays
 * one action too many, in the wrong order, or before the accounts reseed,
 * makes the world throw.
 */
import { PROFILES } from "./deployProfiles.mjs";
import { JOURNEY, reseedWritesToApply } from "./deployRecette.mjs";

const FX = PROFILES.staging.recette;
const U = FX.uids;

/** Wallet units of each party's fee share: [buyer, seller]. */
function feeShares(type, fee) {
  if (type === "exchange") {
    const feeMinor = Math.round(fee * 100);
    const buyer = Math.floor(feeMinor / 2);
    return [buyer, feeMinor - buyer];
  }
  const buyer = Math.floor(fee / 2) * 100;
  return [buyer, fee * 100 - buyer];
}
export const NOW = Date.parse("2026-12-04T10:00:00Z");
export const DAY = 86_400_000;

export function fixtureDoc(role, extra) { return { demoFixture: FX.marker, demoRole: role, ...extra }; }

/** A consistent, idle staging world. `tweak(world)` prepares a scenario. */
export function world(tweak = () => {}) {
  const w = {
    users: {}, profiles: {}, wallets: {}, lots: {}, inventory: [],
    proposals: new Map(), deliveries: new Map(), seq: 0,
    calls: [], writes: [], progress: [], receipt: null, cleared: 0, reseedCalls: 0,
    fees: { ...FX.courierFees }, signInFails: null,
    // Defects the recette must catch.
    settleAtOutbound: false, leakSellerHold: false, leakDeducted: false, skipReceivedLots: false,
    terminateInsteadOfSettle: false, publishBroken: false,
    // Called once by io.reseed before it applies anything (a concurrent write).
    beforeReseed: null,
  };
  const future = new Date(NOW + 60 * DAY);
  for (const role of ["seller", "buyer", "courier"]) {
    w.users[role] = fixtureDoc(role, {});
    w.profiles[role] = role === "courier"
      ? fixtureDoc(role, { role: "courier", isActive: true, isAvailable: true })
      : fixtureDoc(role, { subscriptionStatus: "active", hasActiveSubscription: true, subscriptionEndDate: future });
    w.wallets[role] = fixtureDoc(role, { currency: "GHS", available: role === "courier" ? 0 : 500_000, held: 0, deducted: 0 });
  }
  for (const role of ["seller", "buyer"]) {
    const lot = fixtureDoc(role, {
      pharmacyId: U[role], medicineId: FX.medicines[role], availableQuantity: FX.lotStock[role], reservedQuantity: 0,
      totalQuantity: FX.lotStock[role], batch: { lotNumber: `LOT-${role}`, expirationDate: new Date(NOW + 365 * DAY) },
      availabilitySettings: { availableForExchange: false },
    });
    w.lots[role] = lot;
    w.inventory.push({ id: FX.lots[role], ref: lot });
  }
  tweak(w);
  return w;
}

/** The fixture state planReseed reads, as io.fixtureState gives it. */
export const stateOf = (w) => structuredClone({ users: w.users, profiles: w.profiles, wallets: w.wallets, lots: w.lots });

const err = (m) => { throw new Error(m); };
export const lotById = (w, id) => w.inventory.find((i) => i.id === id)?.ref;

function receive(w, ownerUid, source, quantity) {
  w.inventory.push({ id: `recv-${++w.seq}`, ref: { pharmacyId: ownerUid, medicineId: source.medicineId,
    availableQuantity: quantity, batch: { lotNumber: source.batch.lotNumber },
    availabilitySettings: { availableForExchange: false } } });
}

/** Releases what create/accept took, as a termination would (no settlement). */
function terminate(w, p, d) {
  const [halfBuyer, halfSeller] = feeShares(p.details.type, d.courierFee);
  if (p.details.type === "purchase") {
    const total = p.details.totalPrice * 100;
    w.wallets.buyer.deducted -= total; w.wallets.buyer.available += total;
  } else {
    const buyerLot = lotById(w, p.details.exchangeInventoryItemId);
    const sellerLot = lotById(w, p.inventoryItemId);
    buyerLot.reservedQuantity -= p.details.exchangeQuantity; buyerLot.availableQuantity += p.details.exchangeQuantity;
    sellerLot.reservedQuantity -= p.details.quantity; sellerLot.availableQuantity += p.details.quantity;
    w.wallets.buyer.held -= halfBuyer; w.wallets.buyer.available += halfBuyer;
    w.wallets.seller.held -= halfSeller; w.wallets.seller.available += halfSeller;
  }
  d.status = "cancelled";
  p.status = "cancelled";
}

function settle(w, p, d) {
  if (w.terminateInsteadOfSettle) return terminate(w, p, d);
  const fee = d.courierFee;
  const [halfBuyer, halfSeller] = feeShares(p.details.type, fee);
  const sellerLot = lotById(w, p.inventoryItemId);
  if (p.details.type === "purchase") {
    const total = p.details.totalPrice * 100;
    if (w.wallets.buyer.available < halfBuyer) err("failed-precondition: buyer cannot pay its courier fee share");
    if (!w.leakDeducted) w.wallets.buyer.deducted -= total;
    w.wallets.buyer.available -= halfBuyer;
    w.wallets.seller.available += total - halfSeller;
    sellerLot.availableQuantity -= p.details.quantity;
  } else {
    const buyerLot = lotById(w, p.details.exchangeInventoryItemId);
    if (w.wallets.buyer.held < halfBuyer || w.wallets.seller.held < halfSeller) err("failed-precondition: fee hold missing");
    w.wallets.buyer.held -= halfBuyer;
    w.wallets.seller.held -= halfSeller;
    buyerLot.reservedQuantity -= p.details.exchangeQuantity;
    sellerLot.reservedQuantity -= p.details.quantity;
    if (!w.skipReceivedLots) receive(w, U.seller, buyerLot, p.details.exchangeQuantity);
  }
  if (!w.skipReceivedLots) receive(w, U.buyer, sellerLot, p.details.quantity);
  w.wallets.courier.available += fee;
  if (w.leakSellerHold) { w.wallets.seller.held += halfSeller; w.wallets.seller.available -= halfSeller; }
  d.status = "delivered";
  p.status = "completed";
}

export const CALLABLES = {
  createExchangeProposal(w, uid, data) {
    if (uid !== data.fromPharmacyId) err("proposer mismatch");
    const target = lotById(w, data.inventoryItemId);
    if (!target || target.pharmacyId !== data.toPharmacyId) err("target lot not owned by toPharmacyId");
    if (target.batch.expirationDate.getTime() < NOW) err("target lot expired");
    const d = data.details;
    const published = target.availabilitySettings.availableForExchange;
    if (d.type === "exchange" ? published !== true : published === false) err("target lot is not available for exchange");
    if (d.type === "purchase") {
      const total = d.totalPrice * 100;
      if (target.availableQuantity < d.quantity) err("not enough stock");
      if (w.wallets.buyer.available < total) err("insufficient funds");
      w.wallets.buyer.available -= total; w.wallets.buyer.held += total;
    } else {
      const offered = lotById(w, d.exchangeInventoryItemId);
      if (!offered || offered.pharmacyId !== data.fromPharmacyId || offered.medicineId !== d.exchangeMedicineId) {
        err("offered lot does not match");
      }
      if (offered.availableQuantity < d.exchangeQuantity) err("offered quantity unavailable");
      offered.availableQuantity -= d.exchangeQuantity; offered.reservedQuantity += d.exchangeQuantity;
    }
    const id = `proposal-${++w.seq}`;
    w.proposals.set(id, { id, status: "pending", fromPharmacyId: data.fromPharmacyId, toPharmacyId: data.toPharmacyId,
      inventoryItemId: data.inventoryItemId, details: d, deliveryId: null });
    return { proposalId: id };
  },
  acceptExchangeProposal(w, uid, { proposalId }) {
    const p = w.proposals.get(proposalId);
    if (!p || p.status !== "pending" || p.toPharmacyId !== uid) err("cannot accept");
    const type = p.details.type;
    const fee = w.fees[type];
    const [halfBuyer, halfSeller] = feeShares(type, fee);
    const half = { buyer: halfBuyer, seller: halfSeller };
    if (type === "purchase") {
      const total = p.details.totalPrice * 100;
      w.wallets.buyer.held -= total; w.wallets.buyer.deducted += total;
    } else {
      const sellerLot = lotById(w, p.inventoryItemId);
      if (sellerLot.availableQuantity < p.details.quantity) err("seller stock unavailable");
      for (const r of ["buyer", "seller"]) if (w.wallets[r].available < half[r]) err(`${r} cannot hold its fee share`);
      sellerLot.availableQuantity -= p.details.quantity; sellerLot.reservedQuantity += p.details.quantity;
      for (const r of ["buyer", "seller"]) { w.wallets[r].available -= half[r]; w.wallets[r].held += half[r]; }
    }
    const id = `delivery-${++w.seq}`;
    w.deliveries.set(id, { id, proposalId, status: "pending", courierId: null, courierFee: fee,
      fromPharmacyId: p.toPharmacyId, toPharmacyId: p.fromPharmacyId, proposalType: type,
      ...(type === "exchange" ? { stockTransit: { version: 1, outbound: { state: "reserved" }, return: { state: "reserved" } } } : {}) });
    p.status = "accepted"; p.deliveryId = id;
    return { deliveryId: id };
  },
  assignCourierToDelivery(w, uid, { deliveryId }) {
    const d = w.deliveries.get(deliveryId);
    if (!d || d.courierId || d.status !== "pending") err("cannot assign");
    const c = w.profiles.courier;
    if (uid !== U.courier || c.role !== "courier" || c.isActive !== true) err("COURIER_NOT_ACTIVE");
    d.courierId = uid; d.status = "accepted";
    return { ok: true };
  },
  cancelExchangeProposal(w, uid, { proposalId, action }) {
    const p = w.proposals.get(proposalId);
    if (!p || p.status !== "pending" || action !== "cancel" || p.fromPharmacyId !== uid) err("cannot cancel");
    if (p.details.type === "purchase") {
      const total = p.details.totalPrice * 100;
      w.wallets.buyer.held -= total; w.wallets.buyer.available += total;
    } else {
      const offered = lotById(w, p.details.exchangeInventoryItemId);
      offered.reservedQuantity -= p.details.exchangeQuantity; offered.availableQuantity += p.details.exchangeQuantity;
    }
    p.status = "cancelled";
    return { ok: true };
  },
  sandboxDeliveryAdvance(w, uid, { deliveryId, action }) {
    const d = w.deliveries.get(deliveryId);
    if (!d || d.courierId !== uid) err("not the courier");
    const p = w.proposals.get(d.proposalId);
    const j = d.sandboxJourney ?? { outboundPhase: d.status === "picked_up" ? "picked_up" : "assigned", returnPhase: "not_required" };
    const step = JOURNEY.findIndex(([a]) => a === action);
    const [, to] = JOURNEY[step];
    const from = step === 0 ? "assigned" : JOURNEY[step - 1][1];
    const exchange = p.details.type === "exchange";
    if (step < 4) {
      if (action === "confirm_delivered" && j.outboundPhase === "delivered") {
        if (exchange && d.stockTransit.outbound.state === "received_pending") return { idempotent: true };
      }
      if (j.outboundPhase === to) return { idempotent: true };
      if (j.outboundPhase !== from) err(`${action} requires ${from}, at ${j.outboundPhase}`);
      j.outboundPhase = to;
      if (action === "confirm_pickup") { d.status = "picked_up"; if (exchange) d.stockTransit.outbound.state = "in_transit"; }
      if (action === "confirm_delivered") {
        if (exchange) {
          d.stockTransit.outbound.state = "received_pending"; j.returnPhase = "awaiting_return";
          if (w.settleAtOutbound) settle(w, p, d);
        } else settle(w, p, d);
      }
    } else {
      if (!exchange || j.outboundPhase !== "delivered") err("no return leg");
      if (action === "confirm_return_delivered" && j.returnPhase === "return_delivered") {
        if (d.status !== "delivered") settle(w, p, d);
        d.sandboxJourney = j;
        return { settled: true };
      }
      if (j.returnPhase === to) return { idempotent: true };
      const rfrom = step === 4 ? "awaiting_return" : JOURNEY[step - 1][1];
      if (j.returnPhase !== rfrom) err(`${action} requires ${rfrom}, at ${j.returnPhase}`);
      j.returnPhase = to;
      if (action === "confirm_return_pickup") d.stockTransit.return.state = "in_transit";
      if (action === "confirm_return_delivered") { d.stockTransit.return.state = "received_pending"; settle(w, p, d); }
    }
    d.sandboxJourney = j;
    return { ok: true };
  },
};

export function io(w) {
  const clone = (x) => (x === null || x === undefined ? x : structuredClone(x));
  const roleOfToken = (token) => token.slice(4);
  const pathDoc = (p) => {
    const [col, id] = p.split("/");
    const role = Object.keys(U).find((r) => U[r] === id);
    if (col === "users") return w.users[role];
    if (col === "pharmacies" || col === "couriers") return w.profiles[role];
    if (col === "wallets") return w.wallets[role];
    if (col === "pharmacy_inventory") return lotById(w, id);
    if (col === "exchange_proposals") return w.proposals.get(id);
    if (col === "deliveries") return w.deliveries.get(id);
    return null;
  };
  return {
    now: () => NOW,
    clearReceipt: async () => { w.cleared += 1; w.receipt = null; },
    signIn: async (role) => {
      w.calls.push(`signIn ${role}`);
      if (w.signInFails === role) throw new Error("INVALID_LOGIN_CREDENTIALS");
      return `tok-${role}`;
    },
    call: async (name, token, data) => {
      const role = roleOfToken(token);
      w.calls.push(`${name} ${role} ${data.action ?? ""}`.trim());
      return CALLABLES[name](w, U[role], data);
    },
    read: async (p) => clone(pathDoc(p)),
    inFlight: async () => ({ proposals: clone([...w.proposals.values()]), deliveries: clone([...w.deliveries.values()]) }),
    fixtureState: async () => stateOf(w),
    // Mirrors realDeps.recette.reseed: marker and role re-checked, `expect`
    // enforced, an `onlyIfBelow` write skipped if its field rose meanwhile.
    reseed: async (writes) => {
      // Every invocation counts, even one whose writes all end up skipped.
      w.reseedCalls += 1;
      if (w.beforeReseed) { const hook = w.beforeReseed; w.beforeReseed = null; hook(w); }
      const docs = writes.map((x) => clone(pathDoc(x.path)) ?? null);
      for (const x of reseedWritesToApply({ writes, docs, marker: FX.marker })) {
        w.writes.push(x.path);
        w.calls.push(`reseed ${x.path}`);
        Object.assign(pathDoc(x.path), x.data);
      }
    },
    publishLot: async (token, lotId) => {
      w.calls.push("publishLot");
      const lot = lotById(w, lotId);
      if (!lot || lot.pharmacyId !== U[roleOfToken(token)]) err("publishLot: not the owner's lot");
      if (!w.publishBroken) lot.availabilitySettings.availableForExchange = true;
    },
    unpublishLot: async (token, lotId) => {
      w.calls.push("unpublishLot");
      const lot = lotById(w, lotId);
      if (!lot || lot.pharmacyId !== U[roleOfToken(token)]) err("unpublishLot: not the owner's lot");
      lot.availabilitySettings.availableForExchange = false;
    },
    readLotAsClient: async (token, lotId) => {
      w.calls.push("readLotAsClient");
      const lot = lotById(w, lotId);
      if (lot?.pharmacyId !== U.seller || lot.availabilitySettings.availableForExchange !== true) err("lot not readable as published");
    },
    snapshot: async () => clone({
      wallets: w.wallets, lots: w.lots,
      inventory: Object.fromEntries(["seller", "buyer"].map((r) => [r,
        w.inventory.filter((i) => i.ref.pharmacyId === U[r]).map((i) => ({ id: i.id, ...i.ref }))])),
    }),
    progress: async (data) => { w.progress.push(data.step); },
    receipt: async (data) => { w.receipt = data; },
  };
}

/** Drives a trade by hand to a given number of journey actions, then stops. */
export function interrupted(type, actionsDone) {
  return (w) => {
    w.lots.seller.availabilitySettings.availableForExchange = true;
    const details = type === "exchange"
      ? { type, quantity: 3, exchangeMedicineId: FX.medicines.buyer, exchangeInventoryItemId: FX.lots.buyer, exchangeQuantity: 4 }
      : { type, quantity: 2, pricePerUnit: 15.5, totalPrice: 31, currency: "GHS" };
    const { proposalId } = CALLABLES.createExchangeProposal(w, U.buyer,
      { inventoryItemId: FX.lots.seller, fromPharmacyId: U.buyer, toPharmacyId: U.seller, details });
    if (actionsDone < 0) return;
    const { deliveryId } = CALLABLES.acceptExchangeProposal(w, U.seller, { proposalId });
    if (actionsDone === 0) return;
    CALLABLES.assignCourierToDelivery(w, U.courier, { deliveryId });
    for (const [action] of JOURNEY.slice(0, actionsDone - 1)) {
      CALLABLES.sandboxDeliveryAdvance(w, U.courier, { deliveryId, action });
    }
  };
}

