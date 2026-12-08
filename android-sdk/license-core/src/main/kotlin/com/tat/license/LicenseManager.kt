package com.tat.license

import android.content.Context
import android.provider.Settings
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.io.IOException
import java.security.SecureRandom
import java.util.UUID

data class LicenseConfiguration(
    val supabaseUrl: String,
    val publishableKey: String,
    val appCode: String,
    val packageName: String,
    val verificationPublicKey: String,
)

object LicenseManager {
    private lateinit var config: LicenseConfiguration
    private lateinit var api: LicenseApi
    private lateinit var store: SecureStateStore
    private lateinit var deviceKeys: DeviceKeyStore

    fun initialize(context: Context, configuration: LicenseConfiguration) {
        require(configuration.supabaseUrl.startsWith("https://")) {
            "Supabase URL must use HTTPS."
        }
        require(configuration.publishableKey.isNotBlank())
        require(configuration.appCode.matches(Regex("^[A-Z0-9][A-Z0-9_-]{1,63}$")))
        require(configuration.packageName == context.packageName) {
            "Configured package name does not match the installed application."
        }
        require(configuration.verificationPublicKey.isNotBlank())
        config = configuration
        api = createLicenseApi(configuration.supabaseUrl, configuration.publishableKey)
        store = SecureStateStore(context.applicationContext, configuration.appCode)
        deviceKeys = DeviceKeyStore(configuration.appCode)
    }

    suspend fun checkLicense(context: Context): LicenseResult = withContext(Dispatchers.IO) {
        ensureInitialized()
        val saved = store.read()
        try {
            val app = post(
                "check-app",
                jsonBody(
                    "app_code" to config.appCode,
                    "package_name" to config.packageName,
                ),
            )
            val mode = modeFrom(app["security_mode"]?.jsonPrimitive?.contentOrNull)
                ?: return@withContext result(LicenseState.ERROR, message = "INVALID_SECURITY_MODE")
            if (app["is_active"]?.jsonPrimitive?.booleanOrNull != true) {
                return@withContext result(LicenseState.APPLICATION_DISABLED, mode)
            }

            var deviceUuid = saved.string("device_uuid")
            var licenseId = saved.string("license_id")
            val requestId = saved.string("request_id")
            if (mode == LicenseMode.PRIVATE && licenseId == null) {
                return@withContext result(LicenseState.PRIVATE_ACTIVATION_REQUIRED, mode)
            }
            if (deviceUuid == null) {
                deviceUuid = UUID.randomUUID().toString()
                store.write(saved.withValues("device_uuid" to deviceUuid))
            }

            if (mode == LicenseMode.REQUEST && licenseId == null) {
                if (requestId == null) {
                    return@withContext result(
                        LicenseState.REQUEST_REQUIRED,
                        mode,
                        deviceUuid = deviceUuid,
                    )
                }
                val request = post(
                    "check-request-status",
                    jsonBody(
                        "app_code" to config.appCode,
                        "package_name" to config.packageName,
                        "device_uuid" to deviceUuid,
                    ).withProof(deviceProof("request-status", requireNotNull(deviceUuid))),
                )
                when (request["status"]?.jsonPrimitive?.contentOrNull) {
                    "PENDING" -> return@withContext result(
                        LicenseState.PENDING,
                        mode,
                        requestId = request["request_id"]?.jsonPrimitive?.contentOrNull ?: requestId,
                        deviceUuid = deviceUuid,
                    )
                    "DENIED" -> return@withContext result(
                        LicenseState.DENIED,
                        mode,
                        requestId = request["request_id"]?.jsonPrimitive?.contentOrNull ?: requestId,
                        deviceUuid = deviceUuid,
                    )
                    "APPROVED" -> {
                        licenseId = request["license_id"]?.jsonPrimitive?.contentOrNull
                        if (licenseId == null) {
                            return@withContext result(LicenseState.VERIFICATION_REQUIRED, mode)
                        }
                        store.write(saved.withValues("license_id" to licenseId))
                    }
                    else -> return@withContext result(LicenseState.VERIFICATION_REQUIRED, mode)
                }
            }

            val androidId = androidId(context)
            if (mode == LicenseMode.OPEN && licenseId == null) {
                val proof = deviceProof("open-registration", requireNotNull(deviceUuid))
                return@withContext acceptOnline(
                    post(
                        "register-open-device",
                        jsonBody(
                            "app_code" to config.appCode,
                            "package_name" to config.packageName,
                            "device_uuid" to deviceUuid,
                            "android_id" to androidId,
                        ).withProof(proof),
                    ),
                    mode,
                )
            }
            acceptOnline(
                post(
                    "verify-license",
                    jsonBody(
                        "app_code" to config.appCode,
                        "package_name" to config.packageName,
                        "license_id" to licenseId,
                        "device_uuid" to deviceUuid,
                        "android_id" to androidId,
                    ).withProof(deviceProof("license-verification", requireNotNull(deviceUuid))),
                ),
                mode,
            )
        } catch (error: LicenseApiException) {
            result(stateFor(error.code), saved.mode(), error.code)
        } catch (_: IOException) {
            offlineOrRequired(saved)
        } catch (error: Exception) {
            result(LicenseState.ERROR, saved.mode(), error.message)
        }
    }

    suspend fun submitRequest(
        context: Context,
        username: String,
        phone: String,
        email: String,
        organisation: String,
        note: String? = null,
    ): LicenseResult = withContext(Dispatchers.IO) {
        ensureInitialized()
        val saved = store.read()
        val deviceUuid = saved.string("device_uuid")
            ?: return@withContext result(LicenseState.VERIFICATION_REQUIRED, LicenseMode.REQUEST)
        if (
            username.isBlank() || phone.isBlank() || organisation.isBlank() ||
            !email.matches(Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$"))
        ) {
            return@withContext result(
                LicenseState.ERROR,
                LicenseMode.REQUEST,
                "INVALID_REQUEST_DETAILS",
                deviceUuid = deviceUuid,
            )
        }
        try {
            val proof = deviceProof("request-submit", deviceUuid)
            val response = post(
                "submit-license-request",
                jsonBody(
                    "app_code" to config.appCode,
                    "package_name" to config.packageName,
                    "device_uuid" to deviceUuid,
                    "android_id" to androidId(context),
                    "username" to username.trim(),
                    "phone" to phone.trim(),
                    "email" to email.trim(),
                    "organisation" to organisation.trim(),
                    "note" to note?.trim(),
                ).withProof(proof),
            )
            val requestId = response["request_id"]?.jsonPrimitive?.contentOrNull
                ?: return@withContext result(LicenseState.ERROR, LicenseMode.REQUEST, "INVALID_SERVER_RESPONSE")
            store.write(saved.withValues("request_id" to requestId, "mode" to "request"))
            result(LicenseState.PENDING, LicenseMode.REQUEST, requestId = requestId, deviceUuid = deviceUuid)
        } catch (error: LicenseApiException) {
            result(LicenseState.ERROR, LicenseMode.REQUEST, error.code)
        } catch (_: IOException) {
            result(LicenseState.VERIFICATION_REQUIRED, LicenseMode.REQUEST)
        }
    }

    suspend fun activatePrivateLicense(
        context: Context,
        licenseKey: String,
    ): LicenseResult = withContext(Dispatchers.IO) {
        ensureInitialized()
        if (licenseKey.isBlank()) {
            return@withContext result(LicenseState.PRIVATE_ACTIVATION_REQUIRED, LicenseMode.PRIVATE)
        }
        try {
            val saved = store.read()
            val deviceUuid = saved.string("device_uuid") ?: UUID.randomUUID().toString()
            store.write(saved.withValues("device_uuid" to deviceUuid))
            val response = post(
                "activate-private-license",
                jsonBody(
                    "app_code" to config.appCode,
                    "package_name" to config.packageName,
                    "device_uuid" to deviceUuid,
                    "android_id" to androidId(context),
                    "license_key" to licenseKey.trim(),
                ).withProof(deviceProof("private-activation", deviceUuid)),
            )
            acceptOnline(response, LicenseMode.PRIVATE)
        } catch (error: LicenseApiException) {
            result(stateFor(error.code), LicenseMode.PRIVATE, error.code)
        } catch (_: IOException) {
            result(LicenseState.VERIFICATION_REQUIRED, LicenseMode.PRIVATE)
        }
    }

    private suspend fun post(function: String, body: JsonObject): JsonObject {
        val response = api.post(function, body)
        val envelope = response.body()
        if (!response.isSuccessful) {
            throw LicenseApiException(
                envelope?.error ?: "HTTP_${response.code()}",
                response.code(),
            )
        }
        if (envelope?.error != null) {
            throw LicenseApiException(envelope.error, response.code())
        }
        return envelope?.data ?: throw LicenseApiException("INVALID_SERVER_RESPONSE")
    }

    private suspend fun deviceProof(purpose: String, deviceUuid: String): JsonObject {
        val challenge = post(
            "create-device-challenge",
            jsonBody(
                "app_code" to config.appCode,
                "package_name" to config.packageName,
                "device_uuid" to deviceUuid,
                "purpose" to purpose,
            ),
        )
        val challengeId = challenge.string("challenge_id")
            ?: throw LicenseApiException("INVALID_SERVER_RESPONSE")
        val nonce = challenge.string("challenge")
            ?: throw LicenseApiException("INVALID_SERVER_RESPONSE")
        val signingPayload = challenge.string("signing_payload")
            ?: throw LicenseApiException("INVALID_SERVER_RESPONSE")
        return jsonBody(
            "challenge_id" to challengeId,
            "challenge" to nonce,
            "device_public_key" to deviceKeys.publicKeyBase64(),
            "device_signature" to deviceKeys.sign(signingPayload),
        )
    }

    private suspend fun acceptOnline(
        response: JsonObject,
        mode: LicenseMode,
    ): LicenseResult {
        val token = response.string("token")
        val licenseId = response.string("license_id")
        val saved = store.read()
        val deviceUuid = response.string("device_uuid") ?: saved.string("device_uuid")
        if (token == null || licenseId == null || deviceUuid == null) {
            return result(LicenseState.VERIFICATION_REQUIRED, mode, "INVALID_SERVER_RESPONSE")
        }
        val claims = LicenseTokenVerifier.verify(token, config.verificationPublicKey)
            ?: return result(LicenseState.VERIFICATION_REQUIRED, mode, "INVALID_VERIFICATION_TOKEN")
        val now = System.currentTimeMillis() / 1000
        val issuedAt = claims["iat"]?.jsonPrimitive?.longOrNull
        val expiresAt = claims["exp"]?.jsonPrimitive?.longOrNull
        val bindingVersion = claims["binding_version"]?.jsonPrimitive?.longOrNull
        if (
            claims.string("app_code") != config.appCode ||
            claims.string("license_id") != licenseId ||
            claims.string("device_uuid") != deviceUuid ||
            claims.string("security_mode") != mode.name.lowercase() ||
            claims.string("device_key_fingerprint") != deviceKeys.fingerprint() ||
            bindingVersion == null || bindingVersion <= 0 ||
            claims.string("status") != "APPROVED" ||
            claims["app_active"]?.jsonPrimitive?.booleanOrNull != true ||
            issuedAt == null || expiresAt == null ||
            expiresAt <= now || issuedAt > now + 60 ||
            expiresAt - issuedAt > 72 * 60 * 60
        ) {
            return result(LicenseState.VERIFICATION_REQUIRED, mode, "INVALID_VERIFICATION_TOKEN")
        }

        store.write(
            saved.withValues(
                "mode" to mode.name.lowercase(),
                "license_id" to licenseId,
                "device_uuid" to deviceUuid,
                "binding_version" to bindingVersion.toString(),
                "token" to token,
                "last_seen_epoch_ms" to System.currentTimeMillis().toString(),
            ),
        )
        return result(LicenseState.ALLOWED, mode, licenseId = licenseId, deviceUuid = deviceUuid)
    }

    private fun offlineOrRequired(saved: JsonObject): LicenseResult {
        val mode = saved.mode()
        val token = saved.string("token")
            ?: return if (mode == LicenseMode.REQUEST && saved.string("request_id") != null) {
                result(
                    LicenseState.PENDING,
                    mode,
                    requestId = saved.string("request_id"),
                    deviceUuid = saved.string("device_uuid"),
                )
            } else {
                result(LicenseState.VERIFICATION_REQUIRED, mode)
            }
        val claims = LicenseTokenVerifier.verify(token, config.verificationPublicKey)
            ?: return result(LicenseState.VERIFICATION_REQUIRED, mode)
        val localChallenge = ByteArray(32).also(SecureRandom()::nextBytes)
        val localChallengeText = Base64.encodeToString(
            localChallenge,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
        )
        val nowMillis = System.currentTimeMillis()
        val lastSeen = saved["last_seen_epoch_ms"]?.jsonPrimitive?.longOrNull
            ?: return result(LicenseState.VERIFICATION_REQUIRED, mode)
        if (
            nowMillis < lastSeen ||
            claims.string("app_code") != config.appCode ||
            claims.string("license_id") != saved.string("license_id") ||
            claims.string("device_uuid") != saved.string("device_uuid") ||
            claims.string("security_mode") != mode?.name?.lowercase() ||
            claims.string("device_key_fingerprint") != deviceKeys.fingerprint() ||
            claims["binding_version"]?.jsonPrimitive?.contentOrNull != saved.string("binding_version") ||
            claims.string("status") != "APPROVED" ||
            claims["app_active"]?.jsonPrimitive?.booleanOrNull != true
        ) {
            return result(LicenseState.VERIFICATION_REQUIRED, mode)
        }
        if (!deviceKeys.verifyLocalProof(localChallengeText)) {
            return result(LicenseState.VERIFICATION_REQUIRED, mode)
        }
        val now = nowMillis / 1000
        val issuedAt = claims["iat"]?.jsonPrimitive?.longOrNull
        val expiresAt = claims["exp"]?.jsonPrimitive?.longOrNull
        if (
            issuedAt == null || expiresAt == null ||
            issuedAt > now + 60 || expiresAt <= now ||
            expiresAt - issuedAt > 72 * 60 * 60
        ) {
            return result(LicenseState.VERIFICATION_REQUIRED, mode)
        }
        store.write(saved.withValues("last_seen_epoch_ms" to nowMillis.toString()))
        return result(
            LicenseState.ALLOWED,
            mode,
            licenseId = saved.string("license_id"),
            deviceUuid = saved.string("device_uuid"),
            offline = true,
        )
    }

    private fun androidId(context: Context): String =
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
            ?.takeIf { it.isNotBlank() }
            ?: throw IllegalStateException("ANDROID_ID_UNAVAILABLE")

    private fun modeFrom(value: String?): LicenseMode? = when (value) {
        "open" -> LicenseMode.OPEN
        "request" -> LicenseMode.REQUEST
        "private" -> LicenseMode.PRIVATE
        else -> null
    }

    private fun stateFor(error: String): LicenseState = when {
        "EXPIRED" in error -> LicenseState.EXPIRED
        "REVOKED" in error -> LicenseState.REVOKED
        "DEVICE_" in error -> LicenseState.DEVICE_NOT_AUTHORIZED
        "DEACTIVATED" in error || "NOT_FOUND" in error -> LicenseState.DEACTIVATED
        "APPLICATION_DISABLED" in error -> LicenseState.APPLICATION_DISABLED
        "SECURITY_MODE_MISMATCH" in error -> LicenseState.PRIVATE_ACTIVATION_REQUIRED
        "KEY_RESET" in error || "USED" in error || "INVALID" in error -> LicenseState.PRIVATE_ACTIVATION_REQUIRED
        else -> LicenseState.ERROR
    }

    private fun result(
        state: LicenseState,
        mode: LicenseMode? = null,
        message: String? = null,
        licenseId: String? = null,
        requestId: String? = null,
        deviceUuid: String? = null,
        offline: Boolean = false,
    ) = LicenseResult(state, mode, message, licenseId, requestId, deviceUuid, offline)

    private fun ensureInitialized() {
        check(::config.isInitialized && ::api.isInitialized && ::store.isInitialized && ::deviceKeys.isInitialized) {
            "Call LicenseManager.initialize before using the SDK."
        }
    }

    private fun JsonObject.string(key: String): String? =
        this[key]?.let { if (it == JsonNull) null else it.jsonPrimitive.contentOrNull }

    private fun JsonObject.mode(): LicenseMode? =
        modeFrom(string("mode"))

    private fun JsonObject.withValues(vararg values: Pair<String, String?>): JsonObject =
        JsonObject(toMutableMap().apply {
            values.forEach { (key, value) ->
                this[key] = value?.let(::JsonPrimitive) ?: JsonNull
            }
        })

    private fun JsonObject.withProof(proof: JsonObject): JsonObject =
        JsonObject(toMutableMap().apply { putAll(proof) })
}
