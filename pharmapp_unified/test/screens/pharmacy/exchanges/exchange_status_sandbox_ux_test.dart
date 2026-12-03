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
}
