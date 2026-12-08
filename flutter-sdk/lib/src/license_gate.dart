// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import 'license_manager.dart';
import 'license_result.dart';

class LicenseGate extends StatefulWidget {
  const LicenseGate({
    required this.child,
    super.key,
    this.loadingBuilder,
    this.onResult,
  });

  final Widget child;
  final WidgetBuilder? loadingBuilder;
  final ValueChanged<LicenseResult>? onResult;

  @override
  State<LicenseGate> createState() => _LicenseGateState();
}

class _LicenseGateState extends State<LicenseGate> {
  LicenseResult? _result;
  bool _loading = true;
  bool _submitting = false;
  final _formKey = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _organisation = TextEditingController();
  final _note = TextEditingController();
  final _licenseKey = TextEditingController();

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _username.dispose();
    _phone.dispose();
    _email.dispose();
    _organisation.dispose();
    _note.dispose();
    _licenseKey.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    setState(() => _loading = true);
    final result = await LicenseManager.checkLicense();
    if (!mounted) return;
    setState(() {
      _result = result;
      _loading = false;
    });
    widget.onResult?.call(result);
  }

  Future<void> _submitRequest() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _submitting = true);
    final result = await LicenseManager.submitRequest(
      username: _username.text,
      phone: _phone.text,
      email: _email.text,
      organisation: _organisation.text,
      note: _note.text,
    );
    if (!mounted) return;
    setState(() {
      _result = result;
      _submitting = false;
    });
    widget.onResult?.call(result);
  }

  Future<void> _activate() async {
    if (_licenseKey.text.trim().isEmpty) return;
    setState(() => _submitting = true);
    final result = await LicenseManager.activatePrivateLicense(_licenseKey.text);
    if (!mounted) return;
    setState(() {
      _result = result;
      _submitting = false;
      if (result.allowed) _licenseKey.clear();
    });
    widget.onResult?.call(result);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return widget.loadingBuilder?.call(context) ??
          const Center(child: CircularProgressIndicator());
    }
    final result = _result;
    if (result?.allowed == true) return widget.child;
    if (result == null) return _message(context, 'License verification failed.');

    return Scaffold(
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 430),
          child: Card(
            margin: const EdgeInsets.all(24),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: _screenFor(context, result),
            ),
          ),
        ),
      ),
    );
  }

  Widget _screenFor(BuildContext context, LicenseResult result) {
    switch (result.state) {
      case LicenseState.requestRequired:
        return _requestForm(context);
      case LicenseState.privateActivationRequired:
        return _privateForm(context, result);
      case LicenseState.pending:
        return _message(
          context,
          'Your request is pending administrator approval.',
          retry: true,
        );
      case LicenseState.denied:
        return _message(context, 'Your license request was denied.');
      case LicenseState.expired:
        return _message(context, 'This license has expired.');
      case LicenseState.deactivated:
        return _message(context, 'This license is deactivated.');
      case LicenseState.revoked:
        return _message(context, 'This license has been revoked.');
      case LicenseState.deviceNotAuthorized:
        return _message(context, 'This device is not authorized for this license.');
      case LicenseState.applicationDisabled:
        return _message(context, 'This application has been disabled.');
      case LicenseState.verificationRequired:
        return _message(
          context,
          result.offline
              ? 'Online verification is required to continue.'
              : 'Connect to the internet to verify your license.',
          retry: true,
        );
      case LicenseState.allowed:
        return widget.child;
      case LicenseState.error:
        return _message(context, result.message ?? 'License verification failed.', retry: true);
    }
  }

  Widget _requestForm(BuildContext context) => Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Icon(Icons.assignment_ind_outlined, size: 36),
            const SizedBox(height: 12),
            Text('Request a license', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 16),
            _input(_username, 'Username'),
            _input(_phone, 'Phone', keyboard: TextInputType.phone),
            _input(_email, 'Email', keyboard: TextInputType.emailAddress),
            _input(_organisation, 'Organisation'),
            _input(_note, 'Note (optional)', required: false),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: _submitting ? null : _submitRequest,
              child: _submitting
                  ? const CircularProgressIndicator()
                  : const Text('Submit request'),
            ),
          ],
        ),
      );

  Widget _privateForm(BuildContext context, LicenseResult result) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Icon(Icons.key_outlined, size: 36),
          const SizedBox(height: 12),
          Text('Activate license', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 16),
          TextField(
            controller: _licenseKey,
            decoration: const InputDecoration(labelText: 'License key'),
            textCapitalization: TextCapitalization.characters,
          ),
          if (result.message != null) _errorText(result.message!),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _submitting ? null : _activate,
            child: _submitting
                ? const CircularProgressIndicator()
                : const Text('Verify & activate'),
          ),
        ],
      );

  Widget _input(
    TextEditingController controller,
    String label, {
    TextInputType? keyboard,
    bool required = true,
  }) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: TextFormField(
          controller: controller,
          keyboardType: keyboard,
          decoration: InputDecoration(labelText: label),
          validator: (value) {
            if (required && (value == null || value.trim().isEmpty)) {
              return '$label is required.';
            }
            if (label == 'Email' &&
                value != null &&
                !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(value.trim())) {
              return 'Enter a valid email address.';
            }
            return null;
          },
        ),
      );

  Widget _message(BuildContext context, String text, {bool retry = false}) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.verified_user_outlined, size: 36),
          const SizedBox(height: 12),
          Text(text, textAlign: TextAlign.center),
          if (_result?.message != null) _errorText(_result!.message!),
          if (retry) ...[
            const SizedBox(height: 18),
            FilledButton.tonal(onPressed: _refresh, child: const Text('Retry')),
          ],
        ],
      );

  Widget _errorText(String text) => Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Text(text, style: const TextStyle(color: Colors.red)),
      );
}
