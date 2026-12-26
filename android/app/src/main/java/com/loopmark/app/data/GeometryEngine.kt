package com.loopmark.app.data

import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.LatLngBounds
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

object GeometryEngine {
    private const val EARTH_RADIUS_M = 6_371_008.8
    private const val DEG_TO_RAD = Math.PI / 180.0
    private const val RAD_TO_DEG = 180.0 / Math.PI

    private data class XY(val x: Double, val y: Double)

    data class IntersectionLoop(
        val polygon: List<LatLngPoint>,
        val intersection: LatLngPoint,
        val hitSegmentIndex: Int
    )

    fun haversineDistance(a: LatLngPoint, b: LatLngPoint): Double {
        val dLat = (b.lat - a.lat) * DEG_TO_RAD
        val dLng = (b.lng - a.lng) * DEG_TO_RAD
        val lat1 = a.lat * DEG_TO_RAD
        val lat2 = b.lat * DEG_TO_RAD

        val sinLat = sin(dLat / 2.0)
        val sinLng = sin(dLng / 2.0)
        val h = sinLat * sinLat + cos(lat1) * cos(lat2) * sinLng * sinLng
        return 2.0 * EARTH_RADIUS_M * asin(min(1.0, sqrt(h)))
    }

    fun computePathDistance(points: List<LatLngPoint>): Double {
        var total = 0.0
        for (i in 1 until points.size) {
            total += haversineDistance(points[i - 1], points[i])
        }
        return total
    }

    fun computeTrackDistance(points: List<TrackPoint>): Double {
        var total = 0.0
        for (i in 1 until points.size) {
            total += haversineDistance(points[i - 1].toPoint(), points[i].toPoint())
        }
        return total
    }

    fun computePolygonPerimeter(points: List<LatLngPoint>): Double {
        if (points.size < 2) return 0.0
        return computePathDistance(points) + haversineDistance(points.last(), points.first())
    }

    /**
     * Exact spherical excess area in square meters.
     */
    fun computeSphericalArea(points: List<LatLngPoint>): Double {
        if (points.size < 3) return 0.0
        var total = 0.0
        val n = points.size
        for (i in 0 until n) {
            val p1 = points[i]
            val p2 = points[(i + 1) % n]
            val lng1 = p1.lng * DEG_TO_RAD
            val lng2 = p2.lng * DEG_TO_RAD
            val lat1 = p1.lat * DEG_TO_RAD
            val lat2 = p2.lat * DEG_TO_RAD
            total += (lng2 - lng1) * (2.0 + sin(lat1) + sin(lat2))
        }
        return abs(total * EARTH_RADIUS_M * EARTH_RADIUS_M / 2.0)
    }

    private fun project(point: LatLngPoint, origin: LatLngPoint): XY {
        val cosLat = cos(origin.lat * DEG_TO_RAD)
        return XY(
            x = (point.lng - origin.lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
            y = (point.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M
        )
    }

    private fun unproject(xy: XY, origin: LatLngPoint): LatLngPoint {
        val cosLat = cos(origin.lat * DEG_TO_RAD)
        val safeCos = if (abs(cosLat) < 1e-6) 1e-6 else cosLat
        return LatLngPoint(
            lat = origin.lat + (xy.y / EARTH_RADIUS_M) * RAD_TO_DEG,
            lng = origin.lng + (xy.x / (EARTH_RADIUS_M * safeCos)) * RAD_TO_DEG
        )
    }

    fun computeCentroid(points: List<LatLngPoint>): LatLngPoint {
        if (points.isEmpty()) return LatLngPoint(0.0, 0.0)
        if (points.size < 3) {
            return LatLngPoint(
                lat = points.sumOf { it.lat } / points.size,
                lng = points.sumOf { it.lng } / points.size
            )
        }

        val origin = points.first()
        val local = points.map { project(it, origin) }
        var signedArea = 0.0
        var cx = 0.0
        var cy = 0.0

        for (i in local.indices) {
            val a = local[i]
            val b = local[(i + 1) % local.size]
            val cross = a.x * b.y - b.x * a.y
            signedArea += cross
            cx += (a.x + b.x) * cross
            cy += (a.y + b.y) * cross
        }

        if (abs(signedArea) < 1e-5) {
            return LatLngPoint(
                lat = points.sumOf { it.lat } / points.size,
                lng = points.sumOf { it.lng } / points.size
            )
        }

        signedArea *= 0.5
        return unproject(XY(cx / (6.0 * signedArea), cy / (6.0 * signedArea)), origin)
    }

    fun computeBounds(points: List<LatLngPoint>): LatLngBounds {
        val builder = LatLngBounds.builder()
        points.forEach { builder.include(LatLng(it.lat, it.lng)) }
        return builder.build()
    }

    /**
     * Detects when the newest segment crosses any earlier non-adjacent segment of the trail,
     * extracting the exact closed polygon loop.
     */
    fun findSelfIntersectionLoop(
        trail: List<TrackPoint>,
        minAreaM2: Double = 20.0
    ): IntersectionLoop? {
        val n = trail.size
        if (n < 4) return null

        val origin = trail.first().toPoint()
        val a1 = project(trail[n - 2].toPoint(), origin)
        val a2 = project(trail[n - 1].toPoint(), origin)
        val dx1 = a2.x - a1.x
        val dy1 = a2.y - a1.y

        for (i in 0..(n - 4)) {
            val b1 = project(trail[i].toPoint(), origin)
            val b2 = project(trail[i + 1].toPoint(), origin)
            val dx2 = b2.x - b1.x
            val dy2 = b2.y - b1.y

            val denom = dx1 * dy2 - dy1 * dx2
            if (abs(denom) < 1e-6) continue

            val qpx = b1.x - a1.x
            val qpy = b1.y - a1.y
            val t = (qpx * dy2 - qpy * dx2) / denom
            val u = (qpx * dy1 - qpy * dx1) / denom

            if (t in 0.0..1.0 && u in 0.0..1.0) {
                val intersection = unproject(XY(a1.x + t * dx1, a1.y + t * dy1), origin)
                val loop = buildList {
                    add(intersection)
                    for (k in (i + 1)..(n - 2)) {
                        add(trail[k].toPoint())
                    }
                }
                if (loop.size >= 3 && computeSphericalArea(loop) >= minAreaM2) {
                    return IntersectionLoop(loop, intersection, i)
                }
            }
        }
        return null
    }

    fun checkProximityClosure(
        trail: List<TrackPoint>,
        snapRadiusM: Double,
        minPathM: Double = 40.0
    ): Boolean {
        if (trail.size < 4) return false
        if (computeTrackDistance(trail) < minPathM) return false
        return haversineDistance(trail.first().toPoint(), trail.last().toPoint()) <= snapRadiusM
    }

    fun distanceToStart(trail: List<TrackPoint>): Double {
        if (trail.size < 2) return 0.0
        return haversineDistance(trail.first().toPoint(), trail.last().toPoint())
    }

    fun formatArea(areaM2: Double): String = when {
        areaM2 < 10_000.0 -> "%,d m²".format(areaM2.roundToLong())
        areaM2 < 1_000_000.0 -> "%.2f ha".format(areaM2 / 10_000.0)
        else -> "%.2f km²".format(areaM2 / 1_000_000.0)
    }

    fun formatAreaCompact(areaM2: Double): String = when {
        areaM2 < 10_000.0 -> "%,d m²".format(areaM2.roundToLong())
        areaM2 < 1_000_000.0 -> "%.1f ha".format(areaM2 / 10_000.0)
        else -> "%.2f km²".format(areaM2 / 1_000_000.0)
    }

    fun formatDistance(meters: Double): String = when {
        meters < 1000.0 -> "${meters.roundToInt()} m"
        else -> "%.2f km".format(meters / 1000.0)
    }

    fun formatDuration(ms: Long): String {
        val totalSeconds = (ms / 1000L).coerceAtLeast(0L)
        val hours = totalSeconds / 3600L
        val minutes = (totalSeconds % 3600L) / 60L
        val seconds = totalSeconds % 60L
        return if (hours > 0) {
            "%d:%02d:%02d".format(hours, minutes, seconds)
        } else {
            "%d:%02d".format(minutes, seconds)
        }
    }

    fun formatPace(distanceM: Double, durationMs: Long): String {
        if (distanceM < 10.0 || durationMs < 1000L) return "—"
        val minPerKm = (durationMs / 60_000.0) / (distanceM / 1000.0)
        if (!minPerKm.isFinite() || minPerKm > 99.0) return "—"
        val mins = floor(minPerKm).toInt()
        val secs = ((minPerKm - mins) * 60.0).roundToInt()
        return "%d:%02d /km".format(mins, if (secs == 60) 0 else secs)
    }

    fun generateTerritoryName(activity: ActivityType, timestamp: Long): String {
        val cal = Calendar.getInstance().apply { timeInMillis = timestamp }
        val hour = cal.get(Calendar.HOUR_OF_DAY)
        val period = when {
            hour < 12 -> "Morning"
            hour < 17 -> "Afternoon"
            hour < 21 -> "Evening"
            else -> "Night"
        }
        val act = when (activity) {
            ActivityType.WALK -> "Walk"
            ActivityType.RUN -> "Run"
            ActivityType.CYCLE -> "Ride"
            ActivityType.OTHER -> "Loop"
        }
        val date = SimpleDateFormat("MMM d", Locale.getDefault()).format(Date(timestamp))
        return "$period $act · $date"
    }

    fun generateDemoLoopPoints(
        center: LatLngPoint,
        radiusMeters: Double = 130.0,
        steps: Int = 26
    ): List<LatLngPoint> {
        val startAngle = Random.nextDouble(0.0, Math.PI * 2.0)
        val aspectX = Random.nextDouble(0.85, 1.3)
        val aspectY = Random.nextDouble(0.85, 1.25)
        val offsetDist = radiusMeters * 0.45
        val offsetAngle = Random.nextDouble(0.0, Math.PI * 2.0)
        val loopCenter = unproject(
            XY(cos(offsetAngle) * offsetDist, sin(offsetAngle) * offsetDist),
            center
        )
        return (0..steps).map { i ->
            val theta = startAngle + (i.toDouble() / steps) * Math.PI * 2.0
            val harmonic = 1.0 + 0.14 * sin(theta * 3.0 + 0.4) + 0.08 * cos(theta * 2.0 - 0.7)
            unproject(
                XY(
                    cos(theta) * radiusMeters * aspectX * harmonic,
                    sin(theta) * radiusMeters * aspectY * harmonic
                ),
                loopCenter
            )
        }
    }

    fun toGeoJsonString(territories: List<Territory>): String {
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        val features = JSONArray()
        territories.forEach { t ->
            val ring = JSONArray()
            t.polygon.forEach { p ->
                ring.put(JSONArray().put(p.lng).put(p.lat))
            }
            if (t.polygon.isNotEmpty()) {
                ring.put(JSONArray().put(t.polygon.first().lng).put(t.polygon.first().lat))
            }
            val props = JSONObject()
                .put("id", t.id)
                .put("name", t.name)
                .put("activity", t.activity.name.lowercase(Locale.US))
                .put("color", t.colorHex)
                .put("areaM2", t.areaM2.roundToLong())
                .put("perimeterM", t.perimeterM.roundToLong())
                .put("durationMs", t.durationMs)
                .put("createdAt", iso.format(Date(t.createdAt)))
                .put("closureMethod", t.closureMethod.name.lowercase(Locale.US))
                .put("notes", t.notes)

            val geometry = JSONObject()
                .put("type", "Polygon")
                .put("coordinates", JSONArray().put(ring))

            features.put(
                JSONObject()
                    .put("type", "Feature")
                    .put("properties", props)
                    .put("geometry", geometry)
            )
        }
        return JSONObject()
            .put("type", "FeatureCollection")
            .put("features", features)
            .toString(2)
    }
}
