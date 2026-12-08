package com.tat.license

enum class LicenseMode { OPEN, REQUEST, PRIVATE }

enum class LicenseState {
    ALLOWED,
    REQUEST_REQUIRED,
    PENDING,
    DENIED,
    PRIVATE_ACTIVATION_REQUIRED,
    EXPIRED,
    DEACTIVATED,
    REVOKED,
    DEVICE_NOT_AUTHORIZED,
    APPLICATION_DISABLED,
    VERIFICATION_REQUIRED,
    ERROR,
}

data class LicenseResult(
    val state: LicenseState,
    val mode: LicenseMode? = null,
    val message: String? = null,
    val licenseId: String? = null,
    val requestId: String? = null,
    val deviceUuid: String? = null,
    val offline: Boolean = false,
) {
    val allowed: Boolean get() = state == LicenseState.ALLOWED
}

class LicenseApiException(
    val code: String,
    val statusCode: Int? = null,
) : Exception(code)
