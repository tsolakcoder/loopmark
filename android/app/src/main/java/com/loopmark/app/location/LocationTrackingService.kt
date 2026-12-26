package com.loopmark.app.location

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.loopmark.app.LoopmarkApplication
import com.loopmark.app.data.ActiveSession
import com.loopmark.app.data.ClosureMethod
import com.loopmark.app.data.GeometryEngine
import com.loopmark.app.data.LatLngPoint
import com.loopmark.app.data.SessionSource
import com.loopmark.app.data.Territory
import com.loopmark.app.data.TrackPoint
import com.loopmark.app.ui.MainActivity
import java.util.UUID

/**
 * Foreground location service that maintains high-accuracy GPS tracking even when the
 * screen is locked or the app is backgrounded, automatically closing loops and claiming
 * map territory in real time.
 */
class LocationTrackingService : Service() {

    private lateinit var fusedClient: FusedLocationProviderClient
    private lateinit var callback: LocationCallback
    private val repository by lazy { (application as LoopmarkApplication).repository }

    override fun onCreate() {
        super.onCreate()
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val loc = result.lastLocation ?: return
                val point = TrackPoint(
                    lat = loc.latitude,
                    lng = loc.longitude,
                    timestamp = loc.time,
                    accuracy = if (loc.hasAccuracy()) loc.accuracy else null,
                    heading = if (loc.hasBearing()) loc.bearing else null,
                    speed = if (loc.hasSpeed()) loc.speed else null
                )
                handleNewLocation(point)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopTracking()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START, null -> {
                val notification = buildTrackingNotification("Waiting for GPS signal…")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceCompat.startForeground(
                        this,
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
                startLocationUpdates()
                TrackingStateHolder.setServiceRunning(true)
            }
        }
        return START_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun startLocationUpdates() {
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
            .setMinUpdateIntervalMillis(1000L)
            .setMinUpdateDistanceMeters(2f)
            .setWaitForAccurateLocation(false)
            .build()

        runCatching {
            fusedClient.requestLocationUpdates(request, callback, Looper.getMainLooper())
        }
    }

    private fun stopTracking() {
        runCatching { fusedClient.removeLocationUpdates(callback) }
        TrackingStateHolder.setServiceRunning(false)
    }

    private fun handleNewLocation(point: TrackPoint) {
        TrackingStateHolder.updateLocation(point)

        val session = repository.activeSession.value ?: run {
            updateNotification("Always-on GPS ready")
            return
        }
        if (session.source != SessionSource.GPS) return

        val settings = repository.settings.value
        val accuracy = point.accuracy
        if (accuracy != null && accuracy > settings.minAccuracyM) return

        val last = session.trail.lastOrNull()
        if (last != null && GeometryEngine.haversineDistance(last.toPoint(), point.toPoint()) < 3.0) {
            return
        }

        val nextTrail = (session.trail + point).takeLast(2000)
        val nextDistance = GeometryEngine.computeTrackDistance(nextTrail)

        if (settings.autoCloseLoops) {
            val intersect = GeometryEngine.findSelfIntersectionLoop(nextTrail, minAreaM2 = 20.0)
            if (intersect != null) {
                finalizeTerritory(session, intersect.polygon, ClosureMethod.AUTO_INTERSECTION)
                return
            }

            if (GeometryEngine.checkProximityClosure(nextTrail, settings.snapRadiusM.toDouble(), 40.0)) {
                val poly = nextTrail.dropLast(1).map { it.toPoint() }
                if (poly.size >= 3 && GeometryEngine.computeSphericalArea(poly) >= 10.0) {
                    finalizeTerritory(session, poly, ClosureMethod.AUTO_PROXIMITY)
                    return
                }
            }
        }

        repository.setActiveSession(
            session.copy(
                trail = nextTrail,
                distanceM = nextDistance
            )
        )

        val previewArea = if (nextTrail.size >= 3) {
            GeometryEngine.formatArea(GeometryEngine.computeSphericalArea(nextTrail.map { it.toPoint() }))
        } else {
            "—"
        }
        updateNotification(
            "${GeometryEngine.formatDistance(nextDistance)} walked · Preview $previewArea"
        )
    }

    private fun finalizeTerritory(
        session: ActiveSession,
        polygon: List<LatLngPoint>,
        closureMethod: ClosureMethod
    ) {
        val area = GeometryEngine.computeSphericalArea(polygon)
        if (area < 5.0 || polygon.size < 3) return

        val now = System.currentTimeMillis()
        val territory = Territory(
            id = UUID.randomUUID().toString(),
            name = GeometryEngine.generateTerritoryName(session.activity, now),
            activity = session.activity,
            colorHex = session.colorHex,
            polygon = polygon,
            centroid = GeometryEngine.computeCentroid(polygon),
            areaM2 = area,
            perimeterM = GeometryEngine.computePolygonPerimeter(polygon),
            durationMs = (now - session.startedAt).coerceAtLeast(1000L),
            createdAt = now,
            closureMethod = closureMethod
        )

        repository.setActiveSession(null)
        repository.addTerritory(territory)
        TrackingStateHolder.emitClaimedTerritory(territory)
        notifyCapture(territory)
        updateNotification("Claimed ${GeometryEngine.formatArea(area)} · Ready for next loop")
    }

    private fun buildTrackingNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, LocationTrackingService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, LoopmarkApplication.TRACKING_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Loopmark location active")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Pause", stopIntent)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(NOTIFICATION_ID, buildTrackingNotification(text))
    }

    private fun notifyCapture(territory: Territory) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val notification = NotificationCompat.Builder(this, LoopmarkApplication.CAPTURE_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentTitle("Territory claimed!")
            .setContentText("${GeometryEngine.formatArea(territory.areaM2)} · ${territory.name}")
            .setAutoCancel(true)
            .build()
        manager.notify(CAPTURE_NOTIFICATION_ID, notification)
    }

    override fun onDestroy() {
        stopTracking()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_START = "com.loopmark.app.action.START_TRACKING"
        const val ACTION_STOP = "com.loopmark.app.action.STOP_TRACKING"
        private const val NOTIFICATION_ID = 1001
        private const val CAPTURE_NOTIFICATION_ID = 1002

        fun start(context: Context) {
            val intent = Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_START
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }
}
