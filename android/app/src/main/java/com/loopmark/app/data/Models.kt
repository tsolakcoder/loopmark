package com.loopmark.app.data

import com.google.android.gms.maps.model.LatLng

enum class ActivityType(val label: String) {
    WALK("Walk"),
    RUN("Run"),
    CYCLE("Cycle"),
    OTHER("Other");

    companion object {
        fun fromName(raw: String?): ActivityType =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: WALK
    }
}

enum class ClosureMethod(val label: String) {
    AUTO_PROXIMITY("Closed at start"),
    AUTO_INTERSECTION("Self-intersecting loop"),
    MANUAL("Manual close");

    companion object {
        fun fromName(raw: String?): ClosureMethod =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: MANUAL
    }
}

enum class SessionSource {
    GPS,
    SIMULATED,
    TAP;

    companion object {
        fun fromName(raw: String?): SessionSource =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: GPS
    }
}

data class LatLngPoint(
    val lat: Double,
    val lng: Double
) {
    fun toLatLng(): LatLng = LatLng(lat, lng)
}

data class TrackPoint(
    val lat: Double,
    val lng: Double,
    val timestamp: Long,
    val accuracy: Float? = null,
    val heading: Float? = null,
    val speed: Float? = null
) {
    fun toPoint(): LatLngPoint = LatLngPoint(lat, lng)
    fun toLatLng(): LatLng = LatLng(lat, lng)
}

data class Territory(
    val id: String,
    val name: String,
    val activity: ActivityType,
    val colorHex: String,
    val polygon: List<LatLngPoint>,
    val centroid: LatLngPoint,
    val areaM2: Double,
    val perimeterM: Double,
    val durationMs: Long,
    val createdAt: Long,
    val closureMethod: ClosureMethod,
    val notes: String = ""
)

data class ActiveSession(
    val id: String,
    val activity: ActivityType,
    val colorHex: String,
    val startedAt: Long,
    val trail: List<TrackPoint>,
    val distanceM: Double,
    val source: SessionSource
)

data class AppSettings(
    val alwaysOnLocation: Boolean = true,
    val autoCloseLoops: Boolean = true,
    val followUser: Boolean = true,
    val snapRadiusM: Int = 20,
    val minAccuracyM: Int = 45,
    val preferredActivity: ActivityType = ActivityType.WALK,
    val preferredColorHex: String = TerritoryColors.DEFAULT.hex
)

data class TerritoryColorOption(
    val name: String,
    val hex: String
)

object TerritoryColors {
    val DEFAULT = TerritoryColorOption("Emerald", "#0E9F6E")
    val ALL = listOf(
        DEFAULT,
        TerritoryColorOption("Cobalt", "#2563EB"),
        TerritoryColorOption("Amber", "#D97706"),
        TerritoryColorOption("Crimson", "#DC2626"),
        TerritoryColorOption("Teal", "#0891B2"),
        TerritoryColorOption("Plum", "#7C3AED")
    )
}
