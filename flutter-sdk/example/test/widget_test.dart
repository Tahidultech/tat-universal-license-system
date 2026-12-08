// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:tat_license_example/main.dart' show ProtectedHome;

void main() {
  testWidgets('renders protected application content', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: ProtectedHome()));
    expect(find.text('Protected application content'), findsOneWidget);
  });
}
