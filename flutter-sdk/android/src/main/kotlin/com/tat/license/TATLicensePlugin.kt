package com.tat.license

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.provider.Settings
import android.util.Base64
import io.flutter.embedding.engine.plugins.FlutterPlugin
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.UUID

class TATLicensePlugin : FlutterPlugin, MethodChannel.MethodCallHandler {
    private lateinit var channel: MethodChannel
    private lateinit var context: Context

    override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        context = binding.applicationContext
        channel = MethodChannel(binding.binaryMessenger, "tat_license_sdk/device")
        channel.setMethodCallHandler(this)
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "androidId" -> {
                val androidId = Settings.Secure.getString(
                    context.contentResolver,
                    Settings.Secure.ANDROID_ID,
                )
                if (androidId.isNullOrBlank()) {
                    result.error("ANDROID_ID_UNAVAILABLE", "Android ID is unavailable.", null)
                } else {
                    result.success(androidId)
                }
            }
            "newUuid" -> result.success(UUID.randomUUID().toString())
            "devicePublicKey" -> result.success(
                Base64.encodeToString(deviceKeyPair().public.encoded, Base64.NO_WRAP),
            )
            "signDeviceChallenge" -> {
                val payload = call.argument<String>("payload")
                if (payload == null) {
                    result.error("INVALID_ARGUMENT", "A challenge payload is required.", null)
                } else {
                    val signer = Signature.getInstance("SHA256withECDSA")
                    signer.initSign(deviceKeyPair().private)
                    signer.update(payload.toByteArray(Charsets.UTF_8))
                    result.success(Base64.encodeToString(signer.sign(), Base64.NO_WRAP))
                }
            }
            "verifyDeviceChallenge" -> {
                val payload = call.argument<String>("payload")
                if (payload == null) {
                    result.error("INVALID_ARGUMENT", "A challenge payload is required.", null)
                } else {
                    val pair = deviceKeyPair()
                    val signer = Signature.getInstance("SHA256withECDSA")
                    signer.initSign(pair.private)
                    signer.update(payload.toByteArray(Charsets.UTF_8))
                    val signature = signer.sign()
                    val verifier = Signature.getInstance("SHA256withECDSA")
                    verifier.initVerify(pair.public)
                    verifier.update(payload.toByteArray(Charsets.UTF_8))
                    result.success(verifier.verify(signature))
                }
            }
            else -> result.notImplemented()
        }
    }

    @Synchronized
    private fun deviceKeyPair(): KeyPair {
        val alias = "tat_license_sdk_device"
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val privateKey = keyStore.getKey(alias, null) as? java.security.PrivateKey
        val publicKey = keyStore.getCertificate(alias)?.publicKey
        if (privateKey != null && publicKey != null) return KeyPair(publicKey, privateKey)
        return KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
            .apply {
                initialize(
                    KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
                        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                        .setDigests(KeyProperties.DIGEST_SHA256)
                        .build(),
                )
            }
            .generateKeyPair()
    }

    override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        channel.setMethodCallHandler(null)
    }
}
