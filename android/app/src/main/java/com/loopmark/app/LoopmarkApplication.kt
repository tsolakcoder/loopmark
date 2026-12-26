package com.loopmark.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.google.android.gms.maps.MapsApiSettings
import com.loopmark.app.data.TerritoryRepository

class LoopmarkApplication : Application() {
    lateinit var repository: TerritoryRepository
        private set

    override fun onCreate() {
        super.onCreate()
        MapsApiSettings.addInternalUsageAttributionId(this, "gmp_mcp_codeassist_v1_aistudio")
        repository = TerritoryRepository(this)
        createNotificationChannels()
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java) ?: return

            val trackingChannel = NotificationChannel(
                TRACKING_CHANNEL_ID,
                getString(R.string.tracking_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = getString(R.string.tracking_channel_description)
                setShowBadge(false)
            }

            val captureChannel = NotificationChannel(
                CAPTURE_CHANNEL_ID,
                getString(R.string.capture_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = getString(R.string.capture_channel_description)
            }

            manager.createNotificationChannel(trackingChannel)
            manager.createNotificationChannel(captureChannel)
        }
    }

    companion object {
        const val TRACKING_CHANNEL_ID = "loopmark_tracking"
        const val CAPTURE_CHANNEL_ID = "loopmark_captures"
    }
}
