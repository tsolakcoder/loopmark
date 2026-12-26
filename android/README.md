# Loopmark — Android (Kotlin + Jetpack Compose)

Native Android project implementing always-on background GPS tracking and closed-loop map territory capture using **Kotlin**, **Jetpack Compose**, **Google Maps SDK for Android (Maps Compose)**, and a foreground `LocationTrackingService` backed by `FusedLocationProviderClient`.

## Setup

1. Open the `/android` folder in **Android Studio** (Ladybug or newer recommended).
2. Copy `local.properties.example` to `local.properties` and set:
   ```properties
   sdk.dir=/path/to/your/Android/Sdk
   MAPS_API_KEY=YOUR_GOOGLE_MAPS_ANDROID_API_KEY
   ```
3. In Google Cloud Console, enable **Maps SDK for Android** and restrict your API key to package name `com.loopmark.app` and your debug/release SHA-1 certificate fingerprint.
4. Sync Gradle and run on a device or emulator.

## Building an APK on GitHub

This repository includes `.github/workflows/android-apk.yml`. After pushing to GitHub:

1. Add a repository secret named `MAPS_API_KEY` (**Settings → Secrets and variables → Actions**).
2. Trigger the **Build Android APK** workflow from the **Actions** tab (or push a change under `/android`).
3. Download `app-debug.apk` from the workflow artifact or the **Releases** page (`latest-apk`).

## Features

- **Always-on background location:** Uses a `foregroundServiceType="location"` service with a persistent notification and one-tap pause control so tracking continues with the screen locked.
- **Automatic loop closure:** Detects both returning within the snap radius of the start point and crossing your own trail (self-intersection loop extraction).
- **Exact spherical area & GeoJSON export:** Calculates area in m²/ha/km² and shares any or all territories as GeoJSON via Android's share sheet.
- **Emulator-friendly testing:** Includes **Demo Loop** and **Draw Walk** right from the map screen.
- **Privacy & Terms:** Explicit, revocable location permission controls and Google Maps Platform usage attribution configured in `LoopmarkApplication.kt`.
