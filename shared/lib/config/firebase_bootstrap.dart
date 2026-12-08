/// Firebase start-up shared by `pharmapp_unified` and `admin_panel` (L8, L8b).
///
/// Both `main()` call [initializeFirebaseForBuild]. On a config error it
/// returns the error WITHOUT touching Firebase; `main()` then renders
/// [FirebaseConfigErrorApp] and stops. On success the project id of the app
/// actually initialised is written on the page (L8b).
library firebase_bootstrap;

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

import 'build_flags.dart';
import 'firebase_init_config.dart';
import 'page_identity.dart';

/// Initialises Firebase from the build's `PHARMAPP_FIREBASE_*` defines.
///
/// Returns `null` on success, or the [FirebaseInitConfigError] when a define
/// is empty (Firebase is then NOT initialised and no page identity is
/// written, so a headless `verify` reads nothing and fails).
Future<FirebaseInitConfigError?> initializeFirebaseForBuild() async {
  final FirebaseOptions options;
  try {
    options = resolveBuildFirebaseOptions();
  } on FirebaseInitConfigError catch (e) {
    debugPrint(e.toString());
    return e;
  }

  await Firebase.initializeApp(options: options);

  // Identity of the app ACTUALLY initialised, read back from Firebase rather
  // than from the options we passed in.
  exposeFirebaseProjectId(Firebase.app().options.projectId);

  if (kUseEmulator) {
    await FirebaseAuth.instance.useAuthEmulator(kEmulatorHost, 9099);
    FirebaseFirestore.instance.useFirestoreEmulator(kEmulatorHost, 8080);
    FirebaseFunctions.instanceFor(region: kFunctionsRegion)
        .useFunctionsEmulator(kEmulatorHost, 5001);
  }
  return null;
}

/// Explicit refusal screen shown when the init defines are incomplete.
class FirebaseConfigErrorApp extends StatelessWidget {
  final FirebaseInitConfigError error;

  const FirebaseConfigErrorApp({super.key, required this.error});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      home: Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.error_outline, color: Colors.red, size: 48),
                const SizedBox(height: 16),
                const Text(
                  'Invalid build configuration',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Text(error.message, textAlign: TextAlign.center),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
