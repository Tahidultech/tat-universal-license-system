plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.tat.license.sample"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.tat.license.sample"
        minSdk = 28
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
        buildConfigField(
            "String",
            "SUPABASE_URL",
            "\"${providers.gradleProperty("supabaseUrl").orElse("").get()}\"",
        )
        buildConfigField(
            "String",
            "SUPABASE_PUBLISHABLE_KEY",
            "\"${providers.gradleProperty("publishableKey").orElse("").get()}\"",
        )
        buildConfigField(
            "String",
            "APP_CODE",
            "\"${providers.gradleProperty("appCode").orElse("TAT_SAMPLE").get()}\"",
        )
        buildConfigField(
            "String",
            "LICENSE_PUBLIC_KEY",
            "\"${providers.gradleProperty("licensePublicKey").orElse("").get()}\"",
        )
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation(project(":license-core"))
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
