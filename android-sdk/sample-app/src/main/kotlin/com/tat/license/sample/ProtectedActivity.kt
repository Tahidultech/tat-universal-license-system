package com.tat.license.sample

import android.os.Bundle
import android.widget.TextView
import androidx.activity.ComponentActivity

class ProtectedActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply {
            text = "Protected application content"
            textSize = 20f
            setPadding(32, 32, 32, 32)
        })
    }
}
