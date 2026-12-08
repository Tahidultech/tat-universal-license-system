package com.tat.license

import android.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

internal object LicenseTokenVerifier {
    private const val ED25519_SPKI_PREFIX = "302a300506032b6570032100"

    fun verify(token: String, rawPublicKeyBase64: String): JsonObject? {
        return try {
            val parts = token.split('.')
            if (parts.size != 3) return null
            val header = decodeJson(parts[0])
            if (header["alg"]?.jsonPrimitive?.content != "EdDSA" ||
                header["typ"]?.jsonPrimitive?.content != "JWT"
            ) {
                return null
            }
            val rawKey = Base64.decode(rawPublicKeyBase64, Base64.DEFAULT)
            require(rawKey.size == 32) { "Expected a 32-byte Ed25519 public key." }
            val prefix = hexToBytes(ED25519_SPKI_PREFIX)
            val encodedKey = prefix + rawKey
            val publicKey = KeyFactory.getInstance("Ed25519")
                .generatePublic(X509EncodedKeySpec(encodedKey))
            val verifier = Signature.getInstance("Ed25519")
            verifier.initVerify(publicKey)
            verifier.update("${parts[0]}.${parts[1]}".toByteArray(Charsets.UTF_8))
            if (!verifier.verify(decodeBase64Url(parts[2]))) return null
            decodeJson(parts[1])
        } catch (_: IllegalArgumentException) {
            null
        } catch (_: java.security.GeneralSecurityException) {
            null
        } catch (_: ClassCastException) {
            null
        }
    }

    fun decodeJson(segment: String): JsonObject =
        Json.parseToJsonElement(String(decodeBase64Url(segment), Charsets.UTF_8)) as JsonObject

    private fun decodeBase64Url(value: String): ByteArray =
        Base64.decode(value, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

    private fun hexToBytes(value: String): ByteArray =
        value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}
