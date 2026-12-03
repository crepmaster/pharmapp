/// Build-time flags injected via `--dart-define`.
///
/// One place to consult from anywhere in the codebase. Adding a `main.dart`
/// or a widget-side conditional that scans for `bool.fromEnvironment(...)`
/// creates yet another shadow copy that will drift. Import from here instead.
///
/// The values are `const` so the compiler tree-shakes any branch guarded by
/// a flag that resolves to `false` at build time.
///
/// Step 3 / L8: Firebase INITIALISATION is no longer driven by a flag here.
/// It is parameterised only by the `PHARMAPP_FIREBASE_*` defines read in
/// `firebase_init_config.dart`. The flags below only choose the emulator
/// wiring and the demo BEHAVIOUR, never the target project.
library build_flags;

/// True when the build was launched with `--dart-define=USE_EMULATOR=true`.
/// Used by main.dart wiring and `AuthenticatedHttpService.functionsBaseUrl`
/// to route Firebase Auth / Firestore / Functions to the local emulator.
/// The emulator project id still comes from `PHARMAPP_FIREBASE_PROJECT_ID`
/// (no default: a missing define refuses to start).
const bool kUseEmulator = bool.fromEnvironment('USE_EMULATOR');

/// True when the build was launched with `--dart-define=SANDBOX_UX=true`.
///
/// BEHAVIOUR flag only (demo UX): surfaces the GPS-free journey controls on
/// the courier and pharmacy delivery cards, hides the QR / photo-proof
/// buttons on physical-exchange deliveries, and keeps the courier on the
/// screen after "Delivered". It does NOT select the Firebase project.
/// True for staging builds only; prod builds must leave it unset (the
/// deploy script refuses `SANDBOX_UX=true` for prod, REQ-3-PROD-02).
const bool kSandboxUx = bool.fromEnvironment('SANDBOX_UX');
