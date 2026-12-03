@file:Suppress("UnstableApiUsage")

plugins {
    id("com.android.application")
}
android {
    compileSdk = 33

    defaultConfig {
        applicationId = "com.safearx.cell411"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        minSdk = 27
        targetSdk = 33
        versionCode = 2010020
        versionName = "20.100.20"
    }
    namespace = "com.safearx.cell411"
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
            isRenderscriptDebuggable = true
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    lint {
        baseline = file("baseline.xml")
    }
    buildFeatures {
        aidl = true
    }
}
dependencies {
    implementation(project(mapOf("path" to ":libmodel")))
    implementation(project(mapOf("path" to ":liblogic")))
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.1")
    androidTestImplementation("androidx.test.ext:junit:1.1.5")
    implementation("androidx.annotation:annotation:1.6.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    // Keystore-backed storage for user-owned streaming credentials (never server-bound).
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    // 4.5 retains SDK-33-compatible AndroidX dependencies. Use its view, not deprecated crop activities.
    implementation("com.vanniktech:android-image-cropper:4.5.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    implementation("androidx.exifinterface:exifinterface:1.3.6")
    implementation("androidx.gridlayout:gridlayout:1.0.0")
    implementation("com.google.android.material:material:1.9.0")
    // BYO-RTMP streaming encoder: RTMP/RTMPS push (RTMPS is native) plus MP4
    // record-while-streaming (the save-to-local setting). Pinned at 2.7.2, the
    // newest release with no compileSdk floor (AAR metadata measured
    // 2026-11-28: 2.7.3+ require 36, 2.8.x require 35-37) while this project
    // stays on compileSdk/targetSdk 33.
    implementation("com.github.pedroSG94.RootEncoder:library:2.7.2")
    implementation("com.google.firebase:firebase-messaging:23.3.1")
    implementation("com.google.code.findbugs:jsr305:3.0.2")
    implementation("com.squareup.okhttp3:okhttp:4.11.0")
    // Street-level map: no API key or billing, built-in polygon/marker overlays,
    // shows "© OpenStreetMap contributors" via CopyrightOverlay (attribution
    // approved 2026-11-30).
    implementation("org.osmdroid:osmdroid-android:6.1.20")
    implementation("org.codehaus.mojo:animal-sniffer-annotations:1.23")
    implementation(project(mapOf("path" to ":lex")))
    implementation(project(mapOf("path" to ":utils")))
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.junit.jupiter:junit-jupiter:5.10.0")
    // Real org.json for JVM unit tests (android.jar stubs throw there).
    testImplementation("org.json:json:20240303")
    configurations.implementation {
        exclude(group = "org.jetbrains.kotlin", module= "kotlin-stdlib-jdk8")
    }

}
