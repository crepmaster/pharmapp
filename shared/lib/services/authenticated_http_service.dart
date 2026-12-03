import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:firebase_auth/firebase_auth.dart';
import '../config/build_flags.dart';
import '../config/firebase_init_config.dart';

/// Reusable authenticated HTTP client for all PharmApp services.
/// Injects Firebase ID token as Bearer header on every request.
class AuthenticatedHttpService {
  static final FirebaseAuth _auth = FirebaseAuth.instance;

  // Cloud Functions HTTP base URL, DERIVED from the project id of the build
  // (`PHARMAPP_FIREBASE_PROJECT_ID`, the same define that initialises
  // Firebase — step 3 / L8). No hardcoded prod/staging constant: the same
  // code serves both. Emulator branch unchanged in shape
  // (`http://<host>:<port>/<projectId>/europe-west1`). An empty project id
  // throws `FirebaseInitConfigError` instead of guessing a project.
  static const String _emulatorFunctionsPort =
      String.fromEnvironment('EMULATOR_FUNCTIONS_PORT', defaultValue: '5001');

  /// Base URL for Cloud Functions (europe-west1).
  static String get functionsBaseUrl => functionsBaseUrlFor(
        useEmulator: kUseEmulator,
        projectId: kPharmappFirebaseProjectId,
        emulatorHost: kEmulatorHost,
        emulatorFunctionsPort: _emulatorFunctionsPort,
      );

  /// Returns JSON headers with Bearer token (if user is authenticated).
  static Future<Map<String, String>> authJsonHeaders() async {
    final token = await _auth.currentUser?.getIdToken();
    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  /// Authenticated GET request.
  static Future<http.Response> get(Uri uri) async {
    final headers = await authJsonHeaders();
    return http.get(uri, headers: headers);
  }

  /// Authenticated POST request with JSON body.
  static Future<http.Response> post(
    Uri uri,
    Map<String, dynamic> body,
  ) async {
    final headers = await authJsonHeaders();
    return http.post(uri, headers: headers, body: jsonEncode(body));
  }
}
