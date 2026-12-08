package com.tat.license.sample

import android.app.Application
import com.tat.license.LicenseConfiguration
import com.tat.license.LicenseManager

class TATLicenseSampleApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (
            BuildConfig.SUPABASE_URL.isBlank() ||
            BuildConfig.SUPABASE_PUBLISHABLE_KEY.isBlank() ||
            BuildConfig.LICENSE_PUBLIC_KEY.isBlank()
        ) {
            return
        }
        LicenseManager.initialize(
            applicationContext,
            LicenseConfiguration(
                supabaseUrl = BuildConfig.SUPABASE_URL,
                publishableKey = BuildConfig.SUPABASE_PUBLISHABLE_KEY,
                appCode = BuildConfig.APP_CODE,
                packageName = packageName,
                verificationPublicKey = BuildConfig.LICENSE_PUBLIC_KEY,
            ),
        )
    }
}
