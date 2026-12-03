import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pharmapp_unified/screens/pharmacy/exchanges/exchange_status_screen.dart';

/// `SANDBOX_UX`-gated paths of the pharmacy exchange status screen (step 3 /
/// L8), through the widgets extracted from `ExchangeStatusScreen` so no
/// Firestore stream is needed.
void main() {
  Widget host(Widget child) =>
      MaterialApp(home: Scaffold(body: SingleChildScrollView(child: child)));

  const deliveryData = <String, dynamic>{
    'status': 'pending',
    'paymentStatus': 'held',
  };

  group('DeliveryStatusDetails', () {
    testWidgets('SANDBOX_UX on: demo delivery controls rendered',
        (tester) async {
      await tester.pumpWidget(host(const DeliveryStatusDetails(
        deliveryId: 'd1',
        deliveryData: deliveryData,
        sandboxUxOverride: true,
      )));

      expect(find.text('pending'), findsOneWidget);
      expect(find.text('held'), findsOneWidget);
      expect(find.byType(DemoDeliveryActions), findsOneWidget);
    });

    testWidgets('SANDBOX_UX off (prod): no demo controls, same detail rows',
        (tester) async {
      await tester.pumpWidget(host(const DeliveryStatusDetails(
        deliveryId: 'd1',
        deliveryData: deliveryData,
        sandboxUxOverride: false,
      )));

      expect(find.text('pending'), findsOneWidget);
      expect(find.text('held'), findsOneWidget);
      expect(find.byType(DemoDeliveryActions), findsNothing);
    });

    testWidgets('SANDBOX_UX on: assigned courier makes the controls read-only',
        (tester) async {
      await tester.pumpWidget(host(const DeliveryStatusDetails(
        deliveryId: 'd1',
        deliveryData: {'status': 'accepted', 'courierId': 'c1'},
        sandboxUxOverride: true,
      )));

      final actions =
          tester.widget<DemoDeliveryActions>(find.byType(DemoDeliveryActions));
      expect(actions.readOnly, isTrue);
      expect(actions.allowReset, isFalse);
      expect(find.text('c1'), findsOneWidget);
    });
  });

  group('DeliveryProgressNotice', () {
    testWidgets('SANDBOX_UX on: demo instructions', (tester) async {
      await tester.pumpWidget(
          host(const DeliveryProgressNotice(sandboxUxOverride: true)));
      expect(find.text(DeliveryProgressNotice.sandboxText), findsOneWidget);
      expect(find.text(DeliveryProgressNotice.prodText), findsNothing);
    });

    testWidgets('SANDBOX_UX off (prod): production wording', (tester) async {
      await tester.pumpWidget(
          host(const DeliveryProgressNotice(sandboxUxOverride: false)));
      expect(find.text(DeliveryProgressNotice.prodText), findsOneWidget);
      expect(find.text(DeliveryProgressNotice.sandboxText), findsNothing);
    });
  });

  // Architect review L8 D3: the PRODUCTION path is the one without override
  // (ExchangeStatusScreen passes none). It must follow the build flag. Run
  // this file with and without --dart-define=SANDBOX_UX=true: only both runs
  // together tell `?? kSandboxUx` from a hard-coded `?? false` / `?? true`.
  group('no override follows the build flag', () {
    const sandboxUx = bool.fromEnvironment('SANDBOX_UX');

    testWidgets('DeliveryStatusDetails', (tester) async {
      await tester.pumpWidget(host(const DeliveryStatusDetails(
        deliveryId: 'd1',
        deliveryData: deliveryData,
      )));
      expect(find.byType(DemoDeliveryActions),
          sandboxUx ? findsOneWidget : findsNothing);
    });

    testWidgets('DeliveryProgressNotice', (tester) async {
      await tester.pumpWidget(host(const DeliveryProgressNotice()));
      expect(
          find.text(sandboxUx
              ? DeliveryProgressNotice.sandboxText
              : DeliveryProgressNotice.prodText),
          findsOneWidget);
    });
  });

  test('no production code passes a sandboxUxOverride (test seam only)', () {
    final offenders = <String>[];
    for (final root in ['lib', '../shared/lib', '../admin_panel/lib']) {
      final dir = Directory(root);
      expect(dir.existsSync(), isTrue, reason: '$root not found from ${Directory.current.path}');
      for (final f in dir.listSync(recursive: true).whereType<File>()) {
        if (!f.path.endsWith('.dart')) continue;
        if (RegExp(r'sandboxUxOverride\s*:').hasMatch(f.readAsStringSync())) {
          offenders.add(f.path);
        }
      }
    }
    expect(offenders, isEmpty);
  });
}
