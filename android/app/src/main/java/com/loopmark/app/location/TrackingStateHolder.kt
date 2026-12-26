package com.loopmark.app.location

import com.loopmark.app.data.Territory
import com.loopmark.app.data.TrackPoint
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

object TrackingStateHolder {
    private val _currentLocation = MutableStateFlow<TrackPoint?>(null)
    val currentLocation: StateFlow<TrackPoint?> = _currentLocation.asStateFlow()

    private val _isServiceRunning = MutableStateFlow(false)
    val isServiceRunning: StateFlow<Boolean> = _isServiceRunning.asStateFlow()

    private val _lastClaimedTerritory = MutableStateFlow<Territory?>(null)
    val lastClaimedTerritory: StateFlow<Territory?> = _lastClaimedTerritory.asStateFlow()

    fun updateLocation(point: TrackPoint) {
        _currentLocation.value = point
    }

    fun setServiceRunning(running: Boolean) {
        _isServiceRunning.value = running
    }

    fun emitClaimedTerritory(territory: Territory?) {
        _lastClaimedTerritory.value = territory
    }
}
