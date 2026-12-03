import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pharmapp_shared/config/firebase_bootstrap.dart';
import 'package:pharmapp_shared/config/firebase_config_validator.dart';
import 'package:pharmapp_shared/config/firebase_init_config.dart';
import 'package:pharmapp_shared/config/page_identity.dart';

/// Step 3 / L8 + L8b: one init config for staging and prod, no default,
/// refusal on any empty define, emulator as an explicit third branch.
void main() {
  FirebaseOptions resolve({
    bool useEmulator = false,
    String projectId = 'mediexchange-staging',
    String apiKey = 'k',
    String appId = '1:2:web:3',
    String senderId = '2',
  }) =>
      resolveFirebaseOptions(
        useEmulator: useEmulator,
        projectId: projectId,
        apiKey: apiKey,
        appId: appId,
        senderId: senderId,
      );

  group('resolveFirebaseOptions — hosted (staging / prod)', () {
    test('complete defines → options for exactly that project', () {
      final o = resolve(projectId: 'mediexchange');
      expect(o.projectId, 'mediexchange');
      expect(o.apiKey, 'k');
      expect(o.appId, '1:2:web:3');
      expect(o.messagingSenderId, '2');
      expect(o.authDomain, 'mediexchange.firebaseapp.com');
    });

    final cases = <String, FirebaseOptions Function()>{
      'PHARMAPP_FIREBASE_PROJECT_ID': () => resolve(projectId: ''),
      'PHARMAPP_FIREBASE_API_KEY': () => resolve(apiKey: ''),
      'PHARMAPP_FIREBASE_APP_ID': () => resolve(appId: ''),
      'PHARMAPP_FIREBASE_SENDER_ID': () => resolve(senderId: ''),
    };
    cases.forEach((define, call) {
      test('empty $define → refuses (no fallback)', () {
        expect(
          call,
          throwsA(isA<FirebaseInitConfigError>()
              .having((e) => e.missingDefines, 'missingDefines', [define])
              .having((e) => e.message, 'message', contains(define))),
        );
      });
    });

    test('whitespace-only value counts as empty', () {
      expect(() => resolve(projectId: '  '),
          throwsA(isA<FirebaseInitConfigError>()));
    });

    test('all four empty → all four reported, never demo-pharmapp', () {
      try {
        resolve(projectId: '', apiKey: '', appId: '', senderId: '');
        fail('expected FirebaseInitConfigError');
      } on FirebaseInitConfigError catch (e) {
        expect(e.missingDefines, [
          kDefineProjectId,
          kDefineApiKey,
          kDefineAppId,
          kDefineSenderId,
        ]);
        expect(e.useEmulator, isFalse);
      }
    });
  });

  group('resolveFirebaseOptions — emulator branch', () {
    test('requires the project id too (no demo-pharmapp default)', () {
      expect(
        () => resolve(useEmulator: true, projectId: ''),
        throwsA(isA<FirebaseInitConfigError>()
            .having((e) => e.missingDefines, 'missing', [kDefineProjectId])
            .having((e) => e.useEmulator, 'useEmulator', isTrue)),
      );
    });

    test('only the project id is needed; placeholders for the rest', () {
      final o = resolve(
          useEmulator: true,
          projectId: 'demo-pharmapp',
          apiKey: '',
          appId: '',
          senderId: '');
      expect(o.projectId, 'demo-pharmapp');
      expect(o.apiKey, 'demo-api-key');
      expect(o.authDomain, 'localhost');
    });
  });

  test('build resolver refuses unless all four init defines are set', () {
    // `flutter test` normally runs without PHARMAPP_FIREBASE_*: the real
    // build entry point must refuse rather than pick any project. If ONE of
    // them is passed (e.g. only the project id), it must still refuse.
    const all = String.fromEnvironment(kDefineProjectId) != '' &&
        String.fromEnvironment(kDefineApiKey) != '' &&
        String.fromEnvironment(kDefineAppId) != '' &&
        String.fromEnvironment(kDefineSenderId) != '';
    if (all) {
      expect(resolveBuildFirebaseOptions().projectId,
          const String.fromEnvironment(kDefineProjectId).trim());
    } else {
      expect(resolveBuildFirebaseOptions,
          throwsA(isA<FirebaseInitConfigError>()));
    }
  });

  test('init defines carry NO default value (absent define → empty)', () {
    // Catches a future `defaultValue: 'demo-pharmapp'` (or any default).
    const values = {
      kDefineProjectId: [
        bool.hasEnvironment(kDefineProjectId),
        kPharmappFirebaseProjectId
      ],
      kDefineApiKey: [bool.hasEnvironment(kDefineApiKey), kPharmappFirebaseApiKey],
      kDefineAppId: [bool.hasEnvironment(kDefineAppId), kPharmappFirebaseAppId],
      kDefineSenderId: [
        bool.hasEnvironment(kDefineSenderId),
        kPharmappFirebaseSenderId
      ],
    };
    values.forEach((name, v) {
      if (v[0] == false) expect(v[1], isEmpty, reason: name);
    });
  });

  group('functionsBaseUrlFor', () {
    test('derived from the project id', () {
      expect(functionsBaseUrlFor(useEmulator: false, projectId: 'mediexchange'),
          'https://europe-west1-mediexchange.cloudfunctions.net');
      expect(
          functionsBaseUrlFor(
              useEmulator: false, projectId: 'mediexchange-staging'),
          'https://europe-west1-mediexchange-staging.cloudfunctions.net');
    });

    test('emulator branch keeps its shape', () {
      expect(
          functionsBaseUrlFor(
              useEmulator: true,
              projectId: 'demo-pharmapp',
              emulatorHost: '127.0.0.1',
              emulatorFunctionsPort: '5001'),
          'http://127.0.0.1:5001/demo-pharmapp/europe-west1');
    });

    test('empty project id refuses', () {
      expect(() => functionsBaseUrlFor(useEmulator: false, projectId: ''),
          throwsA(isA<FirebaseInitConfigError>()));
    });
  });

  group('appHostingOriginFor (Paystack callbackUrl)', () {
    test('prod → app-mediexchange site (per .firebaserc)', () {
      expect(appHostingOriginFor('mediexchange'),
          'https://app-mediexchange.web.app');
    });
    test('staging → its default site', () {
      expect(appHostingOriginFor('mediexchange-staging'),
          'https://mediexchange-staging.web.app');
    });
    test('empty refuses', () {
      expect(() => appHostingOriginFor(''),
          throwsA(isA<FirebaseInitConfigError>()));
    });
  });

  group('FirebaseConfigValidator accepts both deploy targets', () {
    for (final pid in ['mediexchange', 'mediexchange-staging']) {
      test(pid, () {
        expect(
            FirebaseConfigValidator.validateConfiguration(FirebaseOptions(
              apiKey: 'k',
              appId: 'a',
              messagingSenderId: 's',
              projectId: pid,
            )),
            isTrue);
      });
    }
  });

  test('page identity is a no-op off the web (VM test)', () {
    exposeFirebaseProjectId('mediexchange');
    expect(readExposedFirebaseProjectId(), isNull);
    expect(kFirebaseProjectIdAttribute, 'data-firebase-project-id');
  });

  testWidgets('FirebaseConfigErrorApp names the missing define',
      (tester) async {
    await tester.pumpWidget(const FirebaseConfigErrorApp(
      error: FirebaseInitConfigError([kDefineProjectId], useEmulator: false),
    ));
    expect(find.text('Invalid build configuration'), findsOneWidget);
    expect(find.textContaining(kDefineProjectId), findsOneWidget);
    expect(find.byType(MaterialApp), findsOneWidget);
  });
}
