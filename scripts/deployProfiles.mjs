/**
 * deployProfiles — the two deployment targets, as constant versioned data.
 *
 * Step-3 contract (docs/release/CONTRACT_STEP3_DEPLOY_GHA.md), lot L1: every
 * constant that used to be hard-coded for staging in the deployment scripts
 * comes from here. A profile is chosen by its exact project id; nothing is
 * inferred, and an unknown project is refused.
 *
 * Changing a value in this file changes what a deployment does: it goes
 * through CODEOWNERS review (D8/D9) like any other code.
 */

/** Phases each profile accepts (REQ-3-PHASE-01). */
const STAGING_PHASES = Object.freeze(["preflight", "expand", "recette", "contract", "verify"]);
const PROD_PHASES = Object.freeze(["preflight", "expand", "contract", "verify"]);

/** Every phase name any profile may accept, for argument validation. */
export const ALL_PHASES = Object.freeze(["preflight", "expand", "recette", "contract", "verify"]);

/**
 * The only workflow allowed to run a non-preflight phase (REQ-3-RUN-01).
 * A guard against mistakes, not a security boundary: WIF + D6 are.
 */
export const DEPLOY_WORKFLOW_REF = "crepmaster/pharmapp/.github/workflows/deploy.yml@refs/heads/main";

/**
 * REQ-3-PROMO-07 — oldest deployer commit a deployment may embed. Read from
 * `main` by the workflow's `gate` job (L3), with a sed pattern that accepts
 * only this exact line shape: keep it on one line, double-quoted, 40
 * lowercase hex characters. Raise it after every fix to a deployment guard.
 *
 * History of the floor:
 *   bcb5e7da = merge commit of PR #11 (08/12/2026), the first commit of
 *     `main` carrying the step-3 deployer (L1-L9);
 *   55db22a4 = merge commit of PR #18 (20/12/2026), the first commit of
 *     `main` whose recette refuses before any business write
 *     (REQ-3-RECETTE-04, contract v3.4). An older SHA would still reseed the
 *     fixture accounts before refusing;
 *   00c96915 = merge commit of PR #22 (20/12/2026), the first commit of
 *     `main` without the anonymous createAdminUser endpoint (lot H1) and
 *     whose staging profile lists it in allowedDeletions. An older SHA would
 *     redeploy that endpoint, or recreate it publicly once it is deleted.
 */
export const MIN_DEPLOYER_SHA = "00c96915329eca24ce3c8b2f6155821c0b5f8fb5";

/** Keys a functions/.env* file may NEVER carry, whatever the profile. */
export const FORBIDDEN_FUNCTIONS_ENV_KEYS = Object.freeze(["FUNCTIONS_EMULATOR"]);

/**
 * Dart defines that must never reach a deployed web build (REQ-3-PROD-02):
 * the emulator switch, the legacy emulator project id and the legacy staging
 * defines that L8 replaced with PHARMAPP_FIREBASE_*.
 */
export const FORBIDDEN_WEB_DEFINES = Object.freeze([
  "USE_EMULATOR",
  "FIREBASE_PROJECT_ID",
  "USE_STAGING",
  "STAGING_API_KEY",
  "STAGING_APP_ID",
  "STAGING_SENDER_ID",
  "STAGING_PROJECT_ID",
]);

/** The Firebase web init defines (L8), all required, none with a default. */
export const WEB_INIT_DEFINES = Object.freeze([
  "PHARMAPP_FIREBASE_PROJECT_ID",
  "PHARMAPP_FIREBASE_API_KEY",
  "PHARMAPP_FIREBASE_APP_ID",
  "PHARMAPP_FIREBASE_SENDER_ID",
]);

function hostingSite(name, dir, site) {
  return Object.freeze({ name, dir, site, url: `https://${site}.web.app/` });
}

export const PROFILES = Object.freeze({
  staging: Object.freeze({
    name: "staging",
    projectId: "mediexchange-staging",
    githubEnvironment: "staging",
    region: "europe-west1",
    runtime: "nodejs22",
    phases: STAGING_PHASES,
    // Order matters: it is the order of firebase.json's `hosting` array.
    hosting: Object.freeze([
      hostingSite("admin", "admin_panel", "mediexchange-staging-admin"),
      hostingSite("app", "pharmapp_unified", "mediexchange-staging"),
    ]),
    healthUrl: "https://europe-west1-mediexchange-staging.cloudfunctions.net/health",
    proofDocId: "staging-functions-expand",
    // Files firebase-tools loads for this project (`.env`, `.env.<projectId>`,
    // `.env.<alias>` from .firebaserc), all validated (REQ-3-PROD-01).
    functionsEnvFiles: Object.freeze([".env", ".env.mediexchange-staging", ".env.staging"]),
    // Allowlist of keys and the exact value each must carry. A key listed
    // here is REQUIRED in the project file; any other key is refused.
    functionsEnv: Object.freeze({ SANDBOX_ENABLED: "true" }),
    // The deployed Functions must report these runtime variables.
    remoteFunctionsEnv: Object.freeze({ SANDBOX_ENABLED: "true" }),
    // Behaviour defines (L8). SANDBOX_UX is the demo UX flag, staging only.
    webBehaviourDefines: Object.freeze({ SANDBOX_UX: "true" }),
    // Repository variables (D12) holding the public web config, per site.
    webConfigEnvPrefix: Object.freeze({ app: "PHARMAPP_STAGING_APP", admin: "PHARMAPP_STAGING_ADMIN" }),
    // REQ-3-DEL-01: remote Functions this profile may delete when the commit
    // no longer exports them. createAdminUser: step-4 lot H1 (anonymous
    // super_admin creation, export removed).
    allowedDeletions: Object.freeze(["createAdminUser"]),
    // L5 (REQ-3-RECETTE-01/02): the fixtures the recette phase drives. UIDs
    // and lot IDs are the deterministic ones prepareDemoStaging.mjs gives in
    // its `create` mode ONLY: in `existing` mode it neither uses these UIDs
    // nor marks users/profiles with `demoFixture`, and every recette refuses
    // (RECETTE_FIXTURE_MISSING). A sign-in returning another UID, or a
    // document without this marker, refuses. Emails and passwords are GitHub environment secrets, injected
    // into the recette step only (REQ-3-GHA-08), never versioned.
    recette: Object.freeze({
      marker: "ordre-2026-09-28",
      uids: Object.freeze({
        seller: "demo-ordre-2026-09-28-seller",
        buyer: "demo-ordre-2026-09-28-buyer",
        courier: "demo-ordre-2026-09-28-courier",
      }),
      lots: Object.freeze({ seller: "demo-ordre-2026-09-28-seller-lot", buyer: "demo-ordre-2026-09-28-buyer-lot" }),
      medicines: Object.freeze({ seller: "paracetamol-syrup-120mg-5ml", buyer: "ibuprofen-400mg" }),
      currency: "GHS",
      // Minor-unit decimals of GHS, as system_config.currencies.GHS.decimals:
      // the exchange fee is split in minor units (acceptExchangeProposal). A
      // mismatch refuses (RECETTE_WALLET_DELTA), it never passes silently.
      currencyDecimals: 2,
      // Pharmacy wallets store major x 100: GHS 1,200.
      minWalletUnits: 120000,
      lotStock: Object.freeze({ seller: 50, buyer: 40 }),
      // What one recette consumes from each source lot.
      lotNeeds: Object.freeze({ seller: 5, buyer: 4 }),
      trades: Object.freeze({
        purchase: Object.freeze({ quantity: 2, pricePerUnit: 15.5, totalPrice: 31 }),
        exchange: Object.freeze({ quantity: 3, exchangeQuantity: 4 }),
      }),
      // Reviewed staging city fees (GHS, major units); a change refuses.
      courierFees: Object.freeze({ purchase: 20, exchange: 24 }),
      credentialsEnvPrefix: "PHARMAPP_RECETTE",
      apiKeyEnv: "PHARMAPP_STAGING_APP_API_KEY",
      functionsBaseUrl: "https://europe-west1-mediexchange-staging.cloudfunctions.net",
    }),
    // Staging is the source of a promotion, never its target.
    promotionRequired: false,
    // Remote phases other than preflight may run for this profile.
    remotePhasesEnabled: true,
  }),
  prod: Object.freeze({
    name: "prod",
    projectId: "mediexchange",
    githubEnvironment: "production",
    region: "europe-west1",
    runtime: "nodejs22",
    phases: PROD_PHASES,
    hosting: Object.freeze([
      hostingSite("admin", "admin_panel", "mediexchange-76872"),
      hostingSite("app", "pharmapp_unified", "app-mediexchange"),
    ]),
    healthUrl: "https://europe-west1-mediexchange.cloudfunctions.net/health",
    // Where the prod proof lives is a step-4 decision (contract §6.4).
    proofDocId: null,
    functionsEnvFiles: Object.freeze([".env", ".env.mediexchange", ".env.prod"]),
    // Empty allowlist: SANDBOX_ENABLED (and any other key) is refused.
    functionsEnv: Object.freeze({}),
    // SANDBOX_ENABLED must be ABSENT from every deployed prod Function.
    remoteFunctionsEnv: Object.freeze({ SANDBOX_ENABLED: null }),
    webBehaviourDefines: Object.freeze({}),
    webConfigEnvPrefix: Object.freeze({ app: "PHARMAPP_PROD_APP", admin: "PHARMAPP_PROD_ADMIN" }),
    // REQ-3-DEL-03: empty in step 3.
    allowedDeletions: Object.freeze([]),
    // No recette runs in prod. `contract` nevertheless demands a recette
    // receipt of the SHA for EVERY profile (deploy.mjs demoRecette): what a
    // prod contract must accept instead (the staging receipt of the promoted
    // SHA, PROMO-02/04) is a step-4 decision. Do not add a per-profile switch
    // that lets prod skip it.
    recette: null,
    // REQ-3-PROMO-02/04: an expand must be promoted from staging.
    promotionRequired: true,
    // D5: no application or data mutation of prod in step 3, and the proof
    // location is undecided (§6.4). expand / contract / verify refuse until
    // step 4 flips this in a reviewed change.
    remotePhasesEnabled: false,
  }),
});

/** Resolves a profile by exact project id, or null. */
export function profileForProject(projectId) {
  return Object.values(PROFILES).find((p) => p.projectId === projectId) ?? null;
}

/** Every project id the profiles know, for cross-contamination checks. */
export function knownProjectIds() {
  return Object.values(PROFILES).map((p) => p.projectId);
}
