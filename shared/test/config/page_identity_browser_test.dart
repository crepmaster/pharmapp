@TestOn('browser')
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:pharmapp_shared/config/page_identity.dart';

/// L8b in a real browser: the attribute lands on `<html>` and reads back.
/// Run with `flutter test --platform chrome test/config/page_identity_browser_test.dart`
/// (skipped on the VM by `@TestOn('browser')`).
void main() {
  test('exposes the project id on document.documentElement', () {
    exposeFirebaseProjectId('mediexchange-staging');
    expect(readExposedFirebaseProjectId(), 'mediexchange-staging');
  });
}
