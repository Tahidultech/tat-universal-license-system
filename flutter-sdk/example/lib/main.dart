// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:tat_license_sdk/tat_license_sdk.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await LicenseManager.initialize(
    supabaseUrl: const String.fromEnvironment('TAT_SUPABASE_URL'),
    publishableKey: const String.fromEnvironment('TAT_SUPABASE_PUBLISHABLE_KEY'),
    appCode: const String.fromEnvironment('TAT_APP_CODE', defaultValue: 'TAT_SAMPLE'),
    verificationPublicKey: const String.fromEnvironment('TAT_LICENSE_PUBLIC_KEY'),
  );
  runApp(const SampleApp());
}

class SampleApp extends StatelessWidget {
  const SampleApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'TAT License Example',
        theme: ThemeData(colorSchemeSeed: Colors.deepPurple, useMaterial3: true),
        home: const LicenseGate(child: ProtectedHome()),
      );
}

class ProtectedHome extends StatelessWidget {
  const ProtectedHome({super.key});

  @override
  Widget build(BuildContext context) => const Scaffold(
        body: Center(child: Text('Protected application content')),
      );
}
