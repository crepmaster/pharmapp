/// Single Firebase initialisation config for `pharmapp_unified` and
/// `admin_panel` (step 3 / L8 + L8b).
///
/// The SAME code runs in staging and in prod; only the `--dart-define`
/// values differ. There is no `firebase_options.dart` any more and no
/// default value: an empty define refuses to start, it never falls back on
/// another project (the old `FIREBASE_PROJECT_ID` silently defaulted to the
/// emulator project `demo-pharmapp`).
///
///   flutter build web \
///     --dart-define=PHARMAPP_FIREBASE_PROJECT_ID=mediexchange-staging \
///     --dart-define=PHARMAPP_FIREBASE_API_KEY=... \
///     --dart-define=PHARMAPP_FIREBASE_APP_ID=... \
///     --dart-define=PHARMAPP_FIREBASE_SENDER_ID=... \
///     --dart-define=SANDBOX_UX=true          # staging only
///
/// Local emulator (third explicit branch, project id still required):
///
///   flutter run -d chrome \
///     --dart-define=USE_EMULATOR=true \
///     --dart-define=PHARMAPP_FIREBASE_PROJECT_ID=demo-pharmapp
library firebase_init_config;

import 'package:firebase_core/firebase_core.dart';

import 'build_flags.dart';

/// Names of the init defines. Exposed so error messages and tests use the
/// exact spelling the deploy script passes.
const String kDefineProjectId = 'PHARMAPP_FIREBASE_PROJECT_ID';
const String kDefineApiKey = 'PHARMAPP_FIREBASE_API_KEY';
const String kDefineAppId = 'PHARMAPP_FIREBASE_APP_ID';
const String kDefineSenderId = 'PHARMAPP_FIREBASE_SENDER_ID';

// No `defaultValue` on purpose: an absent define is the empty string.
const String kPharmappFirebaseProjectId =
    String.fromEnvironment(kDefineProjectId);
const String kPharmappFirebaseApiKey = String.fromEnvironment(kDefineApiKey);
const String kPharmappFirebaseAppId = String.fromEnvironment(kDefineAppId);
const String kPharmappFirebaseSenderId =
    String.fromEnvironment(kDefineSenderId);

/// Emulator host (only read on the `USE_EMULATOR=true` branch).
const String kEmulatorHost =
    String.fromEnvironment('EMULATOR_HOST', defaultValue: 'localhost');

/// Region of every callable / HTTP function.
const String kFunctionsRegion = 'europe-west1';

/// Raised when the init defines are incomplete. The app must render this
/// and stop; it must never initialise Firebase with a guessed project.
class FirebaseInitConfigError implements Exception {
  final List<String> missingDefines;
  final bool useEmulator;

  /// Set when the defines are present but form a forbidden combination
  /// (e.g. SANDBOX_UX on a project that is not a sandbox project).
  final String? forbiddenCombination;

  const FirebaseInitConfigError(this.missingDefines,
      {required this.useEmulator, this.forbiddenCombination});

  String get message => forbiddenCombination != null
      ? 'Forbidden build configuration: $forbiddenCombination. '
          'This build refuses to start.'
      : 'Firebase configuration missing: ${missingDefines.join(', ')} '
      '${missingDefines.length == 1 ? 'is' : 'are'} empty '
      '(${useEmulator ? 'emulator' : 'hosted'} build). '
      'This build refuses to start rather than fall back on another project.';

  @override
  String toString() => 'FirebaseInitConfigError: $message';
}

/// Pure resolver: turns raw define values into the `FirebaseOptions` passed
/// to `Firebase.initializeApp`. Testable by injecting values.
///
/// * `useEmulator == true`: only [projectId] is required; the other fields
///   are the emulator placeholders (the emulator does not check them).
/// * otherwise: all four values are required; `authDomain` is derived from
///   the project id, as the staging build already did.
///
/// Values are trimmed before the emptiness check, so a define set to
/// whitespace is treated as empty.
FirebaseOptions resolveFirebaseOptions({
  required bool useEmulator,
  required bool sandboxUx,
  required String projectId,
  required String apiKey,
  required String appId,
  required String senderId,
}) {
  final pid = projectId.trim();
  // Defence in depth (architect review L8 D2), mirroring the backend gate
  // (L7): the deploy script already refuses these combinations, but a build
  // made by hand must not run demo behaviour, or talk to an emulator while
  // claiming a real project, either.
  if (sandboxUx && pid.isNotEmpty && !isSandboxUxProject(pid)) {
    throw FirebaseInitConfigError(const [],
        useEmulator: useEmulator,
        forbiddenCombination: 'SANDBOX_UX=true on project "$pid"');
  }
  if (useEmulator && pid.isNotEmpty && !pid.startsWith('demo-')) {
    throw FirebaseInitConfigError(const [],
        useEmulator: true,
        forbiddenCombination: 'USE_EMULATOR=true on non-demo project "$pid"');
  }
  if (useEmulator) {
    if (pid.isEmpty) {
      throw const FirebaseInitConfigError([kDefineProjectId], useEmulator: true);
    }
    return FirebaseOptions(
      apiKey: 'demo-api-key',
      appId: '1:123:web:demo',
      messagingSenderId: '123',
      projectId: pid,
      authDomain: 'localhost',
    );
  }

  final missing = <String>[
    if (pid.isEmpty) kDefineProjectId,
    if (apiKey.trim().isEmpty) kDefineApiKey,
    if (appId.trim().isEmpty) kDefineAppId,
    if (senderId.trim().isEmpty) kDefineSenderId,
  ];
  if (missing.isNotEmpty) {
    throw FirebaseInitConfigError(missing, useEmulator: false);
  }
  return FirebaseOptions(
    apiKey: apiKey.trim(),
    appId: appId.trim(),
    messagingSenderId: senderId.trim(),
    projectId: pid,
    authDomain: '$pid.firebaseapp.com',
  );
}

/// The options of THIS build, from the compile-time defines.
/// Projects on which the demo UX (SANDBOX_UX) may run: staging and the local
/// `demo-*` emulator projects. Same set as the backend `sandboxGate` (L7),
/// which accepts `mediexchange-staging` and `demo-pharmapp`.
bool isSandboxUxProject(String projectId) =>
    projectId == 'mediexchange-staging' || projectId.startsWith('demo-');

/// The options of THIS build, from the compile-time defines.
FirebaseOptions resolveBuildFirebaseOptions() => resolveFirebaseOptions(
      useEmulator: kUseEmulator,
      sandboxUx: kSandboxUx,
      projectId: kPharmappFirebaseProjectId,
      apiKey: kPharmappFirebaseApiKey,
      appId: kPharmappFirebaseAppId,
      senderId: kPharmappFirebaseSenderId,
    );

/// Cloud Functions HTTP base URL, derived from the project id.
///
/// Emulator branch unchanged in shape: `http://<host>:<port>/<projectId>/<region>`.
/// Hosted branch: `https://<region>-<projectId>.cloudfunctions.net`.
/// Throws [FirebaseInitConfigError] on an empty project id rather than
/// building a URL that points nowhere (or at a guessed project).
String functionsBaseUrlFor({
  required bool useEmulator,
  required String projectId,
  String emulatorHost = 'localhost',
  String emulatorFunctionsPort = '5001',
}) {
  final pid = projectId.trim();
  if (pid.isEmpty) {
    throw FirebaseInitConfigError([kDefineProjectId], useEmulator: useEmulator);
  }
  return useEmulator
      ? 'http://$emulatorHost:$emulatorFunctionsPort/$pid/$kFunctionsRegion'
      : 'https://$kFunctionsRegion-$pid.cloudfunctions.net';
}

/// Hosting origin of the pharmacy/courier app for a project.
///
/// Mirrors `.firebaserc` `targets.<project>.hosting.app`: prod serves the
/// app on the `app-mediexchange` site (the default `mediexchange` site is
/// not the app). Any other project uses its default site `<projectId>.web.app`
/// (staging: `mediexchange-staging`). Used as the Paystack `callbackUrl`.
String appHostingOriginFor(String projectId) {
  final pid = projectId.trim();
  if (pid.isEmpty) {
    throw const FirebaseInitConfigError([kDefineProjectId], useEmulator: false);
  }
  const appSiteByProject = <String, String>{
    'mediexchange': 'app-mediexchange',
  };
  final site = appSiteByProject[pid] ?? pid;
  return 'https://$site.web.app';
}
