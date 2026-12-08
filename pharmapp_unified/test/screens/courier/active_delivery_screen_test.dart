import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pharmapp_unified/models/delivery.dart';
import 'package:pharmapp_unified/screens/courier/deliveries/active_delivery_screen.dart';
import 'package:pharmapp_unified/screens/courier/deliveries/courier_journey_controls.dart';

/// `SANDBOX_UX`-gated paths of the courier active-delivery screen (step 3 /
/// L8). Both flag values are exercised in ONE run through the
/// `sandboxUxOverride` seam; before L8 this file only passed when run with
/// `--dart-define=USE_STAGING=true` (it failed under a plain `flutter test`).
Delivery _delivery(DeliveryStatus status) => Delivery(
      id: 'delivery-1',
      exchangeId: 'proposal-1',
      courierId: 'courier-1',
      pickup: const DeliveryLocation(
        pharmacyId: 'seller',
        pharmacyName: 'Seller Pharmacy',
        address: 'Pickup Street',
      ),
      delivery: const DeliveryLocation(
        pharmacyId: 'buyer',
        pharmacyName: 'Buyer Pharmacy',
        address: 'Dropoff Street',
      ),
      items: const [],
      status: status,
      courierFee: 10,
      totalPrice: 0,
      currency: 'GHS',
      createdAt: DateTime(2026, 9, 26),
    );

const Map<String, dynamic> _physicalPickedUp = {
  'status': 'picked_up',
  'proposalType': 'exchange',
  'stockTransit': {
    'version': 1,
    'return': {'quantity': 5, 'medicineName': 'Medicine Y'},
  },
  'sandboxJourney': {
    'outboundPhase': 'delivered',
    'returnRequired': true,
    'returnPhase': 'awaiting_return',
  },
};

Future<StreamController<Map<String, dynamic>?>> _pump(
  WidgetTester tester, {
  required bool sandboxUx,
  DeliveryStatus status = DeliveryStatus.accepted,
}) async {
  final updates = StreamController<Map<String, dynamic>?>.broadcast();
  await tester.pumpWidget(MaterialApp(
    home: ActiveDeliveryScreen(
      delivery: _delivery(status),
      deliveryStream: updates.stream,
      sandboxUxOverride: sandboxUx,
    ),
  ));
  return updates;
}

void main() {
  testWidgets(
      'SANDBOX_UX on: physical exchange uses the journey and hides old manual actions',
      (tester) async {
    final updates = await _pump(tester, sandboxUx: true);
    updates.add(_physicalPickedUp);
    await tester.pump();

    expect(find.text('PICKED UP'), findsOneWidget);
    expect(find.byType(CourierJourneyControls), findsOneWidget);
    expect(find.text('Scan Pickup QR Code'), findsNothing);
    expect(find.text('Scan Delivery QR Code'), findsNothing);
    expect(find.text('Photo Proof'), findsNothing);
    expect(find.text('Manual'), findsNothing);
    expect(find.text('Return: 5 × Medicine Y'), findsOneWidget);

    await updates.close();
  });

  testWidgets(
      'SANDBOX_UX off (prod): physical exchange keeps QR + photo proof, no journey controls',
      (tester) async {
    final updates = await _pump(tester, sandboxUx: false);
    updates.add(_physicalPickedUp);
    await tester.pump();

    expect(find.text('PICKED UP'), findsOneWidget);
    expect(find.byType(CourierJourneyControls), findsNothing);
    expect(find.text('Scan Delivery QR Code'), findsOneWidget);
    expect(find.text('Photo Proof'), findsOneWidget);
    expect(find.text('Manual'), findsOneWidget);

    await updates.close();
  });

  testWidgets(
      'SANDBOX_UX on: proof buttons stay hidden until the delivery doc is loaded',
      (tester) async {
    final updates = await _pump(tester, sandboxUx: true);
    await tester.pump();

    expect(find.text('Scan Pickup QR Code'), findsNothing);
    expect(find.byType(CourierJourneyControls), findsOneWidget);

    // A non-physical delivery once loaded: the proof path comes back.
    updates.add({'status': 'accepted'});
    // One pump delivers the stream event (setState), the next one builds.
    await tester.pump();
    await tester.pump();
    expect(find.text('Scan Pickup QR Code'), findsOneWidget);
    expect(find.text('Photo Proof'), findsOneWidget);

    await updates.close();
  });

  testWidgets(
      'SANDBOX_UX off (prod): pickup proof shown before the delivery doc loads',
      (tester) async {
    final updates = await _pump(tester, sandboxUx: false);
    await tester.pump();

    expect(find.text('Scan Pickup QR Code'), findsOneWidget);
    expect(find.text('Photo Proof'), findsOneWidget);
    expect(find.byType(CourierJourneyControls), findsNothing);

    await updates.close();
  });

  testWidgets('no override follows the build flag (default build: prod path)',
      (tester) async {
    final updates = StreamController<Map<String, dynamic>?>.broadcast();
    await tester.pumpWidget(MaterialApp(
      home: ActiveDeliveryScreen(
        delivery: _delivery(DeliveryStatus.accepted),
        deliveryStream: updates.stream,
      ),
    ));
    await tester.pump();

    const sandboxUx = bool.fromEnvironment('SANDBOX_UX');
    expect(find.byType(CourierJourneyControls),
        sandboxUx ? findsOneWidget : findsNothing);

    await updates.close();
  });
}
