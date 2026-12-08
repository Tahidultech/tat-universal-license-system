package com.tat.license

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

class LicenseGateActivity : ComponentActivity() {
    companion object {
        private const val EXTRA_PROTECTED_ACTIVITY = "protected_activity"

        fun createIntent(
            context: Context,
            protectedActivity: Class<out Activity>,
        ): Intent = Intent(context, LicenseGateActivity::class.java)
            .putExtra(EXTRA_PROTECTED_ACTIVITY, protectedActivity.name)
    }

    private lateinit var container: LinearLayout
    private var protectedActivityName: String? = null
    private var busy = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        protectedActivityName = intent.getStringExtra(EXTRA_PROTECTED_ACTIVITY)
        container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(28), dp(36), dp(28), dp(24))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }
        setContentView(container)
        refresh()
    }

    private fun refresh() {
        runCheck { LicenseManager.checkLicense(this) }
    }

    private fun runCheck(check: suspend () -> LicenseResult) {
        if (busy) return
        busy = true
        renderLoading()
        lifecycleScope.launch {
            val result = check()
            busy = false
            if (!isFinishing) render(result)
        }
    }

    private fun renderLoading() {
        container.removeAllViews()
        container.addView(TextView(this).apply {
            text = "Verifying license…"
            textSize = 18f
        })
    }

    private fun render(result: LicenseResult) {
        if (result.allowed) {
            openProtectedActivity()
            return
        }
        container.removeAllViews()
        container.addView(TextView(this).apply {
            text = titleFor(result.state)
            textSize = 22f
        })
        container.addView(TextView(this).apply {
            text = messageFor(result)
            textSize = 15f
            setPadding(0, dp(12), 0, dp(18))
        })

        when (result.state) {
            LicenseState.REQUEST_REQUIRED -> renderRequestForm()
            LicenseState.PRIVATE_ACTIVATION_REQUIRED -> renderPrivateActivation()
            LicenseState.PENDING,
            LicenseState.VERIFICATION_REQUIRED,
            LicenseState.ERROR,
            LicenseState.DEACTIVATED,
            LicenseState.APPLICATION_DISABLED
            -> addButton("Retry") { refresh() }
            else -> Unit
        }
    }

    private fun renderRequestForm() {
        val username = input("Username")
        val phone = input("Phone")
        val email = input("Email")
        val organisation = input("Organisation")
        val note = input("Note (optional)")
        addButton("Submit request") {
            if (
                username.text.isNullOrBlank() ||
                phone.text.isNullOrBlank() ||
                organisation.text.isNullOrBlank() ||
                !android.util.Patterns.EMAIL_ADDRESS.matcher(email.text.toString().trim()).matches()
            ) {
                showMessage("Enter a username, phone, valid email, and organisation.")
                return@addButton
            }
            runCheck {
                LicenseManager.submitRequest(
                    this,
                    username.text.toString(),
                    phone.text.toString(),
                    email.text.toString(),
                    organisation.text.toString(),
                    note.text.toString().ifBlank { null },
                )
            }
        }
    }

    private fun renderPrivateActivation() {
        val licenseKey = input("License key")
        addButton("Verify & activate") {
            if (licenseKey.text.isNullOrBlank()) {
                showMessage("Enter a license key.")
                return@addButton
            }
            runCheck {
                LicenseManager.activatePrivateLicense(this, licenseKey.text.toString())
            }
        }
    }

    private fun input(label: String): EditText =
        EditText(this).apply {
            hint = label
            isSingleLine = label != "Note (optional)"
            inputType = if (label == "Email") {
                android.text.InputType.TYPE_CLASS_TEXT or
                    android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
            } else {
                android.text.InputType.TYPE_CLASS_TEXT
            }
            container.addView(
                this,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ),
            )
        }

    private fun addButton(label: String, action: () -> Unit) {
        container.addView(Button(this).apply {
            text = label
            setOnClickListener { action() }
        })
    }

    private fun showMessage(message: String) {
        container.addView(TextView(this).apply {
            text = message
            textSize = 13f
        })
    }

    private fun messageFor(result: LicenseResult): String = when (result.state) {
        LicenseState.PENDING -> "Your request is pending administrator approval."
        LicenseState.DENIED -> "Your license request was denied."
        LicenseState.EXPIRED -> "This license has expired."
        LicenseState.DEACTIVATED -> "This license is deactivated."
        LicenseState.REVOKED -> "This license has been revoked."
        LicenseState.DEVICE_NOT_AUTHORIZED -> "This device is not authorized."
        LicenseState.APPLICATION_DISABLED -> "This application has been disabled."
        LicenseState.VERIFICATION_REQUIRED -> "Connect to the internet to verify your license."
        LicenseState.ERROR -> "License verification failed."
        else -> result.message ?: "License activation is required."
    }

    private fun titleFor(state: LicenseState): String = when (state) {
        LicenseState.REQUEST_REQUIRED -> "Request a license"
        LicenseState.PENDING -> "Pending approval"
        LicenseState.DENIED -> "Request denied"
        LicenseState.PRIVATE_ACTIVATION_REQUIRED -> "Activate license"
        LicenseState.EXPIRED -> "License expired"
        LicenseState.DEACTIVATED -> "License deactivated"
        LicenseState.REVOKED -> "License revoked"
        LicenseState.DEVICE_NOT_AUTHORIZED -> "Device not authorized"
        LicenseState.APPLICATION_DISABLED -> "Application disabled"
        LicenseState.VERIFICATION_REQUIRED -> "Verification required"
        LicenseState.ERROR -> "License error"
        LicenseState.ALLOWED -> "License verified"
    }

    private fun openProtectedActivity() {
        val activityName = protectedActivityName
        if (activityName == null) {
            finish()
            return
        }
        val target = try {
            Class.forName(activityName).asSubclass(Activity::class.java)
        } catch (_: ReflectiveOperationException) {
            showMessage("The protected application screen is unavailable.")
            return
        }
        startActivity(Intent(this, target))
        finish()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
