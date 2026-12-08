package com.tat.license

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.MessageDigest

internal class DeviceKeyStore(appCode: String) {
    private val alias = "tat_license_device_${sha256(appCode).take(24)}"

    @Synchronized
    fun publicKeyBase64(): String = Base64.encodeToString(keyPair().public.encoded, Base64.NO_WRAP)

    @Synchronized
    fun sign(message: String): String {
        val signature = Signature.getInstance("SHA256withECDSA")
        signature.initSign(keyPair().private)
        signature.update(message.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(signature.sign(), Base64.NO_WRAP)
    }

    @Synchronized
    fun verifyLocalProof(message: String): Boolean {
        val pair = keyPair()
        val signature = Signature.getInstance("SHA256withECDSA")
        signature.initSign(pair.private)
        signature.update(message.toByteArray(Charsets.UTF_8))
        val proof = signature.sign()
        val verifier = Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(pair.public)
        verifier.update(message.toByteArray(Charsets.UTF_8))
        return verifier.verify(proof)
    }

    fun fingerprint(): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(Base64.decode(publicKeyBase64(), Base64.NO_WRAP))
        return Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    @Synchronized
    private fun keyPair(): KeyPair {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val privateKey = store.getKey(alias, null) as? java.security.PrivateKey
        val publicKey = store.getCertificate(alias)?.publicKey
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

    private fun sha256(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }
}
