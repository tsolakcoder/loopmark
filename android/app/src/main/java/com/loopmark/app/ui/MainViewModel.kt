package com.loopmark.app.ui

import android.app.Application
import android.content.Intent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.loopmark.app.LoopmarkApplication
import com.loopmark.app.data.ActiveSession
import com.loopmark.app.data.ActivityType
import com.loopmark.app.data.AppSettings
import com.loopmark.app.data.ClosureMethod
import com.loopmark.app.data.GeometryEngine
import com.loopmark.app.data.LatLngPoint
import com.loopmark.app.data.SessionSource
import com.loopmark.app.data.Territory
import com.loopmark.app.data.TrackPoint
import com.loopmark.app.location.LocationTrackingService
import com.loopmark.app.location.TrackingStateHolder
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.util.UUID
import kotlin.math.atan2

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as LoopmarkApplication
    private val repository = app.repository

    val territories: StateFlow<List<Territory>> = repository.territories
    val activeSession: StateFlow<ActiveSession?> = repository.activeSession
    val settings: StateFlow<AppSettings> = repository.settings
    val gpsLocation: StateFlow<TrackPoint?> = TrackingStateHolder.currentLocation
    val isServiceRunning: StateFlow<Boolean> = TrackingStateHolder.isServiceRunning
    val lastClaimedTerritory: StateFlow<Territory?> = TrackingStateHolder.lastClaimedTerritory

    private val _selectedTerritoryId = MutableStateFlow<String?>(null)
    val selectedTerritoryId: StateFlow<String?> = _selectedTerritoryId.asStateFlow()

    private val _simulatedLocation = MutableStateFlow<TrackPoint?>(null)
    val simulatedLocation: StateFlow<TrackPoint?> = _simulatedLocation.asStateFlow()

    private val _tapToWalkActive = MutableStateFlow(false)
    val tapToWalkActive: StateFlow<Boolean> = _tapToWalkActive.asStateFlow()

    private val _isSimulating = MutableStateFlow(false)
    val isSimulating: StateFlow<Boolean> = _isSimulating.asStateFlow()

    private val _elapsedMs = MutableStateFlow(0L)
    val elapsedMs: StateFlow<Long> = _elapsedMs.asStateFlow()

    private var simJob: Job? = null
    private var timerJob: Job? = null
    var lastMapCenter: LatLngPoint = LatLngPoint(37.7749, -122.4194)

    init {
        viewModelScope.launch {
            activeSession.collect { session ->
                if (session == null) {
                    timerJob?.cancel()
                    _elapsedMs.value = 0L
                } else if (timerJob?.isActive != true) {
                    timerJob = viewModelScope.launch {
                        while (true) {
                            val current = activeSession.value ?: break
                            _elapsedMs.value = (System.currentTimeMillis() - current.startedAt).coerceAtLeast(0L)
                            delay(1000L)
                        }
                    }
                }
            }
        }
    }

    fun selectTerritory(id: String?) {
        _selectedTerritoryId.value = id
    }

    fun dismissCaptureToast() {
        TrackingStateHolder.emitClaimedTerritory(null)
    }

    fun updateSettings(transform: (AppSettings) -> AppSettings) {
        repository.updateSettings(transform)
    }

    fun startRecording() {
        stopSimulation()
        _tapToWalkActive.value = false
        _selectedTerritoryId.value = null

        val s = settings.value
        val initialTrail = gpsLocation.value?.let { listOf(it) } ?: emptyList()
        repository.setActiveSession(
            ActiveSession(
                id = UUID.randomUUID().toString(),
                activity = s.preferredActivity,
                colorHex = s.preferredColorHex,
                startedAt = System.currentTimeMillis(),
                trail = initialTrail,
                distanceM = 0.0,
                source = SessionSource.GPS
            )
        )
        if (s.alwaysOnLocation) {
            LocationTrackingService.start(app)
        }
    }

    fun closeShapeManually() {
        val current = activeSession.value ?: return
        if (current.trail.size < 3) return
        val polygon = current.trail.map { it.toPoint() }
        if (GeometryEngine.computeSphericalArea(polygon) < 5.0) return

        finalizeTerritory(current, polygon, ClosureMethod.MANUAL)
        stopSimulation()
        _tapToWalkActive.value = false
    }

    fun discardSession() {
        stopSimulation()
        _tapToWalkActive.value = false
        repository.setActiveSession(null)
    }

    fun toggleTapToWalk() {
        stopSimulation()
        val next = !_tapToWalkActive.value
        _tapToWalkActive.value = next
        if (next && activeSession.value == null) {
            val s = settings.value
            _selectedTerritoryId.value = null
            repository.setActiveSession(
                ActiveSession(
                    id = UUID.randomUUID().toString(),
                    activity = s.preferredActivity,
                    colorHex = s.preferredColorHex,
                    startedAt = System.currentTimeMillis(),
                    trail = emptyList(),
                    distanceM = 0.0,
                    source = SessionSource.TAP
                )
            )
        }
    }

    fun onMapTapped(point: LatLngPoint) {
        if (!_tapToWalkActive.value) return
        val trackPt = TrackPoint(
            lat = point.lat,
            lng = point.lng,
            timestamp = System.currentTimeMillis(),
            accuracy = 3f
        )
        _simulatedLocation.value = trackPt
        val current = activeSession.value
        if (current == null) {
            val s = settings.value
            repository.setActiveSession(
                ActiveSession(
                    id = UUID.randomUUID().toString(),
                    activity = s.preferredActivity,
                    colorHex = s.preferredColorHex,
                    startedAt = System.currentTimeMillis(),
                    trail = listOf(trackPt),
                    distanceM = 0.0,
                    source = SessionSource.TAP
                )
            )
        } else {
            appendManualPoint(current, trackPt)
        }
    }

    fun startDemoLoop() {
        stopSimulation()
        _tapToWalkActive.value = false
        _selectedTerritoryId.value = null

        val origin = gpsLocation.value?.toPoint() ?: lastMapCenter
        val points = GeometryEngine.generateDemoLoopPoints(origin, radiusMeters = 130.0, steps = 26)
        val first = TrackPoint(points.first().lat, points.first().lng, System.currentTimeMillis(), 4f)
        val s = settings.value

        repository.setActiveSession(
            ActiveSession(
                id = UUID.randomUUID().toString(),
                activity = s.preferredActivity,
                colorHex = s.preferredColorHex,
                startedAt = System.currentTimeMillis(),
                trail = listOf(first),
                distanceM = 0.0,
                source = SessionSource.SIMULATED
            )
        )
        _simulatedLocation.value = first
        _isSimulating.value = true

        simJob = viewModelScope.launch {
            for (idx in 1 until points.size) {
                delay(320L)
                val current = activeSession.value ?: break
                val nextPt = points[idx]
                val prevPt = points[idx - 1]
                val heading = Math.toDegrees(atan2(nextPt.lng - prevPt.lng, nextPt.lat - prevPt.lat)).toFloat()
                val trackPt = TrackPoint(
                    lat = nextPt.lat,
                    lng = nextPt.lng,
                    timestamp = System.currentTimeMillis(),
                    accuracy = 4f,
                    heading = heading
                )
                _simulatedLocation.value = trackPt
                val closed = appendManualPoint(current, trackPt)
                if (closed) break
            }
            stopSimulation()
        }
    }

    private fun appendManualPoint(session: ActiveSession, point: TrackPoint): Boolean {
        val last = session.trail.lastOrNull()
        if (last != null && GeometryEngine.haversineDistance(last.toPoint(), point.toPoint()) < 1.0) {
            return false
        }

        val nextTrail = (session.trail + point).takeLast(2000)
        val nextDist = GeometryEngine.computeTrackDistance(nextTrail)

        if (settings.value.autoCloseLoops) {
            val intersect = GeometryEngine.findSelfIntersectionLoop(nextTrail, 20.0)
            if (intersect != null) {
                finalizeTerritory(session, intersect.polygon, ClosureMethod.AUTO_INTERSECTION)
                return true
            }
            if (GeometryEngine.checkProximityClosure(nextTrail, settings.value.snapRadiusM.toDouble(), 40.0)) {
                val poly = nextTrail.dropLast(1).map { it.toPoint() }
                if (poly.size >= 3 && GeometryEngine.computeSphericalArea(poly) >= 10.0) {
                    finalizeTerritory(session, poly, ClosureMethod.AUTO_PROXIMITY)
                    return true
                }
            }
        }

        repository.setActiveSession(session.copy(trail = nextTrail, distanceM = nextDist))
        return false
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
        _selectedTerritoryId.value = territory.id
        TrackingStateHolder.emitClaimedTerritory(territory)
    }

    private fun stopSimulation() {
        simJob?.cancel()
        simJob = null
        _isSimulating.value = false
        _simulatedLocation.value = null
    }

    fun updateTerritory(id: String, name: String? = null, notes: String? = null, colorHex: String? = null) {
        repository.updateTerritory(id, name, notes, colorHex)
    }

    fun deleteTerritory(id: String) {
        repository.deleteTerritory(id)
        if (_selectedTerritoryId.value == id) _selectedTerritoryId.value = null
    }

    fun clearAllTerritories() {
        repository.clearAllTerritories()
        _selectedTerritoryId.value = null
    }

    fun setPreferredActivity(activity: ActivityType) {
        repository.updateSettings { it.copy(preferredActivity = activity) }
    }

    fun setPreferredColor(hex: String) {
        repository.updateSettings { it.copy(preferredColorHex = hex) }
    }

    fun shareGeoJson(subset: List<Territory>? = null) {
        val list = subset ?: territories.value
        if (list.isEmpty()) return
        val json = GeometryEngine.toGeoJsonString(list)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "application/geo+json"
            putExtra(Intent.EXTRA_SUBJECT, "Loopmark Territories (GeoJSON)")
            putExtra(Intent.EXTRA_TEXT, json)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        app.startActivity(Intent.createChooser(shareIntent, "Export GeoJSON").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        })
    }

    override fun onCleared() {
        stopSimulation()
        timerJob?.cancel()
        super.onCleared()
    }
}
