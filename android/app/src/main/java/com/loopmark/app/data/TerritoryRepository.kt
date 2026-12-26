package com.loopmark.app.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class TerritoryRepository(context: Context) {
    private val appContext = context.applicationContext
    private val territoriesFile = File(appContext.filesDir, "territories_v1.json")
    private val sessionFile = File(appContext.filesDir, "active_session_v1.json")
    private val settingsFile = File(appContext.filesDir, "settings_v1.json")

    private val _territories = MutableStateFlow(loadTerritories())
    val territories: StateFlow<List<Territory>> = _territories.asStateFlow()

    private val _activeSession = MutableStateFlow(loadSession())
    val activeSession: StateFlow<ActiveSession?> = _activeSession.asStateFlow()

    private val _settings = MutableStateFlow(loadSettings())
    val settings: StateFlow<AppSettings> = _settings.asStateFlow()

    @Synchronized
    fun addTerritory(territory: Territory) {
        val next = listOf(territory) + _territories.value
        _territories.value = next
        saveTerritories(next)
    }

    @Synchronized
    fun updateTerritory(id: String, name: String? = null, notes: String? = null, colorHex: String? = null) {
        val next = _territories.value.map { t ->
            if (t.id == id) {
                t.copy(
                    name = name ?: t.name,
                    notes = notes ?: t.notes,
                    colorHex = colorHex ?: t.colorHex
                )
            } else t
        }
        _territories.value = next
        saveTerritories(next)
    }

    @Synchronized
    fun deleteTerritory(id: String) {
        val next = _territories.value.filterNot { it.id == id }
        _territories.value = next
        saveTerritories(next)
    }

    @Synchronized
    fun clearAllTerritories() {
        _territories.value = emptyList()
        saveTerritories(emptyList())
    }

    @Synchronized
    fun setActiveSession(session: ActiveSession?) {
        _activeSession.value = session
        saveSession(session)
    }

    @Synchronized
    fun updateSettings(transform: (AppSettings) -> AppSettings) {
        val next = transform(_settings.value)
        _settings.value = next
        saveSettings(next)
    }

    private fun saveTerritories(list: List<Territory>) {
        runCatching {
            val arr = JSONArray()
            list.forEach { t ->
                val poly = JSONArray()
                t.polygon.forEach { p ->
                    poly.put(JSONObject().put("lat", p.lat).put("lng", p.lng))
                }
                arr.put(
                    JSONObject()
                        .put("id", t.id)
                        .put("name", t.name)
                        .put("activity", t.activity.name)
                        .put("colorHex", t.colorHex)
                        .put("polygon", poly)
                        .put("centroidLat", t.centroid.lat)
                        .put("centroidLng", t.centroid.lng)
                        .put("areaM2", t.areaM2)
                        .put("perimeterM", t.perimeterM)
                        .put("durationMs", t.durationMs)
                        .put("createdAt", t.createdAt)
                        .put("closureMethod", t.closureMethod.name)
                        .put("notes", t.notes)
                )
            }
            territoriesFile.writeText(arr.toString())
        }
    }

    private fun loadTerritories(): List<Territory> = runCatching {
        if (!territoriesFile.exists()) return emptyList()
        val arr = JSONArray(territoriesFile.readText())
        (0 until arr.length()).map { i ->
            val obj = arr.getJSONObject(i)
            val polyArr = obj.getJSONArray("polygon")
            val poly = (0 until polyArr.length()).map { j ->
                val p = polyArr.getJSONObject(j)
                LatLngPoint(p.getDouble("lat"), p.getDouble("lng"))
            }
            Territory(
                id = obj.getString("id"),
                name = obj.getString("name"),
                activity = ActivityType.fromName(obj.optString("activity")),
                colorHex = obj.optString("colorHex", TerritoryColors.DEFAULT.hex),
                polygon = poly,
                centroid = LatLngPoint(obj.getDouble("centroidLat"), obj.getDouble("centroidLng")),
                areaM2 = obj.getDouble("areaM2"),
                perimeterM = obj.getDouble("perimeterM"),
                durationMs = obj.getLong("durationMs"),
                createdAt = obj.getLong("createdAt"),
                closureMethod = ClosureMethod.fromName(obj.optString("closureMethod")),
                notes = obj.optString("notes", "")
            )
        }
    }.getOrDefault(emptyList())

    private fun saveSession(session: ActiveSession?) {
        runCatching {
            if (session == null) {
                sessionFile.delete()
                return
            }
            val trailArr = JSONArray()
            session.trail.forEach { pt ->
                trailArr.put(
                    JSONObject()
                        .put("lat", pt.lat)
                        .put("lng", pt.lng)
                        .put("timestamp", pt.timestamp)
                        .put("accuracy", pt.accuracy?.toDouble() ?: JSONObject.NULL)
                        .put("heading", pt.heading?.toDouble() ?: JSONObject.NULL)
                        .put("speed", pt.speed?.toDouble() ?: JSONObject.NULL)
                )
            }
            val obj = JSONObject()
                .put("id", session.id)
                .put("activity", session.activity.name)
                .put("colorHex", session.colorHex)
                .put("startedAt", session.startedAt)
                .put("distanceM", session.distanceM)
                .put("source", session.source.name)
                .put("trail", trailArr)
            sessionFile.writeText(obj.toString())
        }
    }

    private fun loadSession(): ActiveSession? = runCatching {
        if (!sessionFile.exists()) return null
        val obj = JSONObject(sessionFile.readText())
        val trailArr = obj.getJSONArray("trail")
        val trail = (0 until trailArr.length()).map { i ->
            val p = trailArr.getJSONObject(i)
            TrackPoint(
                lat = p.getDouble("lat"),
                lng = p.getDouble("lng"),
                timestamp = p.getLong("timestamp"),
                accuracy = if (p.isNull("accuracy")) null else p.getDouble("accuracy").toFloat(),
                heading = if (p.isNull("heading")) null else p.getDouble("heading").toFloat(),
                speed = if (p.isNull("speed")) null else p.getDouble("speed").toFloat()
            )
        }
        ActiveSession(
            id = obj.getString("id"),
            activity = ActivityType.fromName(obj.optString("activity")),
            colorHex = obj.optString("colorHex", TerritoryColors.DEFAULT.hex),
            startedAt = obj.getLong("startedAt"),
            trail = trail,
            distanceM = obj.optDouble("distanceM", 0.0),
            source = SessionSource.fromName(obj.optString("source"))
        )
    }.getOrNull()

    private fun saveSettings(s: AppSettings) {
        runCatching {
            val obj = JSONObject()
                .put("alwaysOnLocation", s.alwaysOnLocation)
                .put("autoCloseLoops", s.autoCloseLoops)
                .put("followUser", s.followUser)
                .put("snapRadiusM", s.snapRadiusM)
                .put("minAccuracyM", s.minAccuracyM)
                .put("preferredActivity", s.preferredActivity.name)
                .put("preferredColorHex", s.preferredColorHex)
            settingsFile.writeText(obj.toString())
        }
    }

    private fun loadSettings(): AppSettings = runCatching {
        if (!settingsFile.exists()) return AppSettings()
        val obj = JSONObject(settingsFile.readText())
        AppSettings(
            alwaysOnLocation = obj.optBoolean("alwaysOnLocation", true),
            autoCloseLoops = obj.optBoolean("autoCloseLoops", true),
            followUser = obj.optBoolean("followUser", true),
            snapRadiusM = obj.optInt("snapRadiusM", 20),
            minAccuracyM = obj.optInt("minAccuracyM", 45),
            preferredActivity = ActivityType.fromName(obj.optString("preferredActivity")),
            preferredColorHex = obj.optString("preferredColorHex", TerritoryColors.DEFAULT.hex)
        )
    }.getOrDefault(AppSettings())
}
