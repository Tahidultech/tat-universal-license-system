package com.tat.license.sample

import android.os.Bundle
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import com.tat.license.LicenseGateActivity
import com.tat.license.LicenseManager
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val message = TextView(this).apply {
            text = "Checking license…"
            textSize = 18f
            setPadding(32, 32, 32, 32)
        }
        setContentView(message)

        if (
            BuildConfig.SUPABASE_URL.isBlank() ||
            BuildConfig.SUPABASE_PUBLISHABLE_KEY.isBlank() ||
            BuildConfig.LICENSE_PUBLIC_KEY.isBlank()
        ) {
            message.text = "Configure Gradle properties before running the sample."
            return
        }

        lifecycleScope.launch {
            val result = LicenseManager.checkLicense(this@MainActivity)
            if (result.allowed) {
                startActivity(android.content.Intent(this@MainActivity, ProtectedActivity::class.java))
            } else {
                startActivity(LicenseGateActivity.createIntent(this@MainActivity, ProtectedActivity::class.java))
            }
            finish()
        }
    }
}
