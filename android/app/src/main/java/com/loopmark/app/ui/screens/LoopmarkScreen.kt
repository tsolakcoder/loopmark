package com.loopmark.app.ui.screens

import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.Dash
import com.google.android.gms.maps.model.Gap
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.*
import com.loopmark.app.data.*
import com.loopmark.app.ui.MainViewModel
import com.loopmark.app.ui.theme.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private fun parseHex(hex: String, alpha: Float = 1f): Color {
    val argb = runCatching { AndroidColor.parseColor(hex) }.getOrDefault(0xFF0E9F6E.toInt())
    return Color(argb).copy(alpha = alpha)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LoopmarkScreen(
    viewModel: MainViewModel,
    hasForegroundPermission: Boolean,
    hasBackgroundPermission: Boolean,
    onRequestForegroundLocation: () -> Unit,
    onRequestBackgroundLocation: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val territories by viewModel.territories.collectAsState()
    val session by viewModel.activeSession.collectAsState()
    val settings by viewModel.settings.collectAsState()
    val gpsLocation by viewModel.gpsLocation.collectAsState()
    val simulatedLocation by viewModel.simulatedLocation.collectAsState()
    val selectedId by viewModel.selectedTerritoryId.collectAsState()
    val tapToWalkActive by viewModel.tapToWalkActive.collectAsState()
    val isSimulating by viewModel.isSimulating.collectAsState()
    val elapsedMs by viewModel.elapsedMs.collectAsState()
    val lastClaimed by viewModel.lastClaimedTerritory.collectAsState()

    var showLedgerSheet by remember { mutableStateOf(false) }
    var mapTypeMenuOpen by remember { mutableStateOf(false) }
    var mapType by remember { mutableStateOf(MapType.NORMAL) }

    val activePos = simulatedLocation ?: gpsLocation
    val defaultLatLng = LatLng(37.7749, -122.4194)
    val cameraPositionState = rememberCameraPositionState {
        position = CameraPosition.fromLatLngZoom(activePos?.toLatLng() ?: defaultLatLng, 14f)
    }

    var hasCenteredOnce by remember { mutableStateOf(false) }

    LaunchedEffect(activePos?.lat, activePos?.lng, settings.followUser, tapToWalkActive) {
        val pos = activePos ?: return@LaunchedEffect
        if (tapToWalkActive) return@LaunchedEffect
        if (!hasCenteredOnce) {
            hasCenteredOnce = true
            cameraPositionState.animate(CameraUpdateFactory.newLatLngZoom(pos.toLatLng(), 16f))
        } else if (settings.followUser) {
            cameraPositionState.animate(CameraUpdateFactory.newLatLng(pos.toLatLng()), 350)
        }
    }

    LaunchedEffect(cameraPositionState.isMoving) {
        if (!cameraPositionState.isMoving) {
            val target = cameraPositionState.position.target
            viewModel.lastMapCenter = LatLngPoint(target.latitude, target.longitude)
        } else if (cameraPositionState.cameraMoveStartedReason == CameraMoveStartedReason.GESTURE) {
            if (settings.followUser) {
                viewModel.updateSettings { it.copy(followUser = false) }
            }
        }
    }

    LaunchedEffect(lastClaimed) {
        if (lastClaimed != null) {
            delay(4500L)
            viewModel.dismissCaptureToast()
        }
    }

    val previewAreaM2 = remember(session?.trail) {
        val t = session?.trail ?: return@remember 0.0
        if (t.size < 3) 0.0 else GeometryEngine.computeSphericalArea(t.map { it.toPoint() })
    }
    val distToStartM = remember(session?.trail) {
        val t = session?.trail ?: return@remember 0.0
        GeometryEngine.distanceToStart(t)
    }
    val nearStart = session != null &&
        session!!.trail.size >= 4 &&
        session!!.distanceM >= 40.0 &&
        distToStartM <= settings.snapRadiusM

    val totalAreaM2 = remember(territories) { territories.sumOf { it.areaM2 } }

    Box(modifier = Modifier.fillMaxSize().background(StoneCanvas)) {
        // Full-bleed Google Map
        GoogleMap(
            modifier = Modifier.fillMaxSize(),
            cameraPositionState = cameraPositionState,
            properties = MapProperties(
                mapType = mapType,
                isMyLocationEnabled = hasForegroundPermission && simulatedLocation == null
            ),
            uiSettings = MapUiSettings(
                myLocationButtonEnabled = false,
                zoomControlsEnabled = false,
                compassEnabled = false,
                mapToolbarEnabled = false
            ),
            onMapClick = { latLng ->
                if (tapToWalkActive) {
                    viewModel.onMapTapped(LatLngPoint(latLng.latitude, latLng.longitude))
                }
            }
        ) {
            // Claimed territory polygons + area labels
            territories.forEach { territory ->
                val isSelected = territory.id == selectedId
                Polygon(
                    points = territory.polygon.map { it.toLatLng() },
                    fillColor = parseHex(territory.colorHex, if (isSelected) 0.34f else 0.2f),
                    strokeColor = parseHex(territory.colorHex, if (isSelected) 1f else 0.85f),
                    strokeWidth = if (isSelected) 9f else 5f,
                    clickable = true,
                    zIndex = if (isSelected) 20f else 10f,
                    onClick = {
                        viewModel.selectTerritory(territory.id)
                        showLedgerSheet = true
                    }
                )

                MarkerComposable(
                    keys = arrayOf(territory.id, isSelected, territory.areaM2),
                    state = remember(territory.id, territory.centroid) {
                        MarkerState(position = territory.centroid.toLatLng())
                    },
                    onClick = {
                        viewModel.selectTerritory(territory.id)
                        showLedgerSheet = true
                        true
                    }
                ) {
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = if (isSelected) SlateInk else SurfaceWhite.copy(alpha = 0.94f),
                        border = BorderStroke(1.dp, if (isSelected) SlateInk else Color.Black.copy(alpha = 0.1f)),
                        shadowElevation = 2.dp
                    ) {
                        Text(
                            text = GeometryEngine.formatAreaCompact(territory.areaM2),
                            color = if (isSelected) Color.White else SlateInk,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
            }

            // Active trail overlays
            session?.let { active ->
                val path = active.trail.map { it.toLatLng() }
                val activeColor = parseHex(active.colorHex)

                if (path.size >= 2) {
                    Polyline(
                        points = path,
                        color = Color.White.copy(alpha = 0.9f),
                        width = 16f,
                        zIndex = 28f
                    )
                    Polyline(
                        points = path,
                        color = activeColor,
                        width = 10f,
                        zIndex = 30f
                    )
                }

                if (path.size >= 3) {
                    Polyline(
                        points = listOf(path.last(), path.first()),
                        color = activeColor,
                        width = 6f,
                        pattern = listOf(Dash(22f), Gap(14f)),
                        zIndex = 27f
                    )
                    Polygon(
                        points = path,
                        fillColor = parseHex(active.colorHex, if (nearStart) 0.24f else 0.12f),
                        strokeColor = Color.Transparent,
                        zIndex = 24f
                    )
                }

                if (path.isNotEmpty()) {
                    Circle(
                        center = path.first(),
                        radius = settings.snapRadiusM.toDouble(),
                        fillColor = parseHex(active.colorHex, if (nearStart) 0.22f else 0.08f),
                        strokeColor = parseHex(active.colorHex, if (nearStart) 0.95f else 0.55f),
                        strokeWidth = if (nearStart) 6f else 4f,
                        zIndex = 25f
                    )
                    MarkerComposable(
                        keys = arrayOf("start", active.id, nearStart),
                        state = remember(active.id, path.first()) {
                            MarkerState(position = path.first())
                        }
                    ) {
                        Box(
                            modifier = Modifier
                                .size(if (nearStart) 22.dp else 16.dp)
                                .clip(CircleShape)
                                .background(activeColor)
                                .border(2.5.dp, Color.White, CircleShape)
                        )
                    }
                }
            }

            // Simulated dot when testing on emulator/desk
            simulatedLocation?.let { sim ->
                MarkerComposable(
                    keys = arrayOf("sim", sim.lat, sim.lng),
                    state = remember(sim.lat, sim.lng) {
                        MarkerState(position = sim.toLatLng())
                    }
                ) {
                    Box(
                        modifier = Modifier
                            .size(16.dp)
                            .clip(CircleShape)
                            .background(parseHex(session?.colorHex ?: settings.preferredColorHex))
                            .border(2.5.dp, Color.White, CircleShape)
                    )
                }
            }
        }

        // Top floating header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = SurfaceWhite.copy(alpha = 0.95f),
                border = BorderStroke(1.dp, Color.Black.copy(alpha = 0.08f)),
                shadowElevation = 3.dp
            ) {
                Row(
                    modifier = Modifier.height(44.dp).padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(
                        text = "Loopmark",
                        fontWeight = FontWeight.Bold,
                        fontSize = 16.sp,
                        color = SlateInk
                    )
                    Box(modifier = Modifier.width(1.dp).height(16.dp).background(Color.Black.copy(alpha = 0.12f)))
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .clickable { showLedgerSheet = true }
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.FormatListBulleted,
                            contentDescription = "Open territories",
                            tint = SlateInk,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = GeometryEngine.formatArea(totalAreaM2),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = SlateInk
                        )
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val gpsActive = settings.alwaysOnLocation && hasForegroundPermission
                Surface(
                    onClick = {
                        if (!hasForegroundPermission) {
                            onRequestForegroundLocation()
                        } else {
                            viewModel.updateSettings { it.copy(alwaysOnLocation = !it.alwaysOnLocation) }
                        }
                    },
                    shape = RoundedCornerShape(12.dp),
                    color = if (gpsActive) SurfaceWhite.copy(alpha = 0.95f) else Color(0xFFFFFBEB),
                    border = BorderStroke(
                        1.dp,
                        if (gpsActive) Color.Black.copy(alpha = 0.08f) else Color(0xFFFDE68A)
                    ),
                    shadowElevation = 3.dp
                ) {
                    Box(modifier = Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (gpsActive) Icons.Default.GpsFixed else Icons.Default.GpsOff,
                            contentDescription = "Toggle always-on GPS",
                            tint = if (gpsActive) SignalEmerald else Color(0xFFB45309),
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }

                Box {
                    Surface(
                        onClick = { mapTypeMenuOpen = true },
                        shape = RoundedCornerShape(12.dp),
                        color = SurfaceWhite.copy(alpha = 0.95f),
                        border = BorderStroke(1.dp, Color.Black.copy(alpha = 0.08f)),
                        shadowElevation = 3.dp
                    ) {
                        Box(modifier = Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Default.Layers,
                                contentDescription = "Map style",
                                tint = SlateInk,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    DropdownMenu(
                        expanded = mapTypeMenuOpen,
                        onDismissRequest = { mapTypeMenuOpen = false }
                    ) {
                        listOf(
                            "Map" to MapType.NORMAL,
                            "Terrain" to MapType.TERRAIN,
                            "Satellite" to MapType.SATELLITE,
                            "Hybrid" to MapType.HYBRID
                        ).forEach { (label, type) ->
                            DropdownMenuItem(
                                text = { Text(label) },
                                onClick = {
                                    mapType = type
                                    mapTypeMenuOpen = false
                                }
                            )
                        }
                    }
                }

                Surface(
                    onClick = {
                        viewModel.updateSettings { it.copy(followUser = true) }
                        activePos?.let { p ->
                            scope.launch {
                                cameraPositionState.animate(
                                    CameraUpdateFactory.newLatLngZoom(p.toLatLng(), 17f)
                                )
                            }
                        }
                    },
                    shape = RoundedCornerShape(12.dp),
                    color = if (settings.followUser) SlateInk else SurfaceWhite.copy(alpha = 0.95f),
                    border = BorderStroke(1.dp, if (settings.followUser) SlateInk else Color.Black.copy(alpha = 0.08f)),
                    shadowElevation = 3.dp
                ) {
                    Box(modifier = Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Default.MyLocation,
                            contentDescription = "Center on location",
                            tint = if (settings.followUser) Color.White else SlateInk,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }
        }

        // Capture Toast
        lastClaimed?.let { claimed ->
            Surface(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .statusBarsPadding()
                    .padding(top = 64.dp, start = 16.dp, end = 16.dp),
                shape = RoundedCornerShape(12.dp),
                color = SlateInk,
                shadowElevation = 8.dp
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(12.dp)
                            .clip(RoundedCornerShape(3.dp))
                            .background(parseHex(claimed.colorHex))
                    )
                    Column(modifier = Modifier.weight(1f, fill = false)) {
                        Text("Territory claimed", color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp)
                        Text(
                            "${GeometryEngine.formatArea(claimed.areaM2)} · ${claimed.name}",
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    IconButton(
                        onClick = { viewModel.dismissCaptureToast() },
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = Color.White.copy(alpha = 0.7f), modifier = Modifier.size(16.dp))
                    }
                }
            }
        }

        // Bottom Controls Dock
        Surface(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 12.dp, vertical = 12.dp),
            shape = RoundedCornerShape(18.dp),
            color = SurfaceWhite.copy(alpha = 0.96f),
            border = BorderStroke(1.dp, Color.Black.copy(alpha = 0.08f)),
            shadowElevation = 8.dp
        ) {
            if (session == null) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(SoftTray)
                                .padding(2.dp),
                            horizontalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            listOf(ActivityType.WALK, ActivityType.RUN, ActivityType.CYCLE).forEach { act ->
                                val selected = settings.preferredActivity == act
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(if (selected) SurfaceWhite else Color.Transparent)
                                        .clickable { viewModel.setPreferredActivity(act) }
                                        .padding(horizontal = 12.dp, vertical = 8.dp)
                                ) {
                                    Text(
                                        text = act.label,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (selected) SlateInk else MutedInk
                                    )
                                }
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            TerritoryColors.ALL.take(5).forEach { option ->
                                val active = settings.preferredColorHex == option.hex
                                Box(
                                    modifier = Modifier
                                        .size(22.dp)
                                        .clip(CircleShape)
                                        .background(parseHex(option.hex))
                                        .then(
                                            if (active) Modifier.border(2.dp, SlateInk, CircleShape)
                                            else Modifier
                                        )
                                        .clickable { viewModel.setPreferredColor(option.hex) }
                                )
                            }
                        }
                    }

                    Button(
                        onClick = { viewModel.startRecording() },
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SlateInk)
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Start Tracking", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    }

                    HorizontalDivider(color = Color.Black.copy(alpha = 0.06f))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Close a loop to claim territory.",
                            fontSize = 12.sp,
                            color = MutedInk
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text(
                                text = "Demo Loop",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = SignalEmerald,
                                modifier = Modifier.clickable { viewModel.startDemoLoop() }
                            )
                            Text(
                                text = "Draw Walk",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = SlateInk,
                                modifier = Modifier.clickable { viewModel.toggleTapToWalk() }
                            )
                        }
                    }
                }
            } else {
                val active = session!!
                val canClose = active.trail.size >= 3 && previewAreaM2 >= 5.0
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        MetricColumn("Distance", GeometryEngine.formatDistance(active.distanceM))
                        MetricColumn(
                            "Preview Area",
                            if (active.trail.size >= 3) GeometryEngine.formatArea(previewAreaM2) else "—"
                        )
                        MetricColumn(
                            "To Start",
                            if (active.trail.size >= 2) GeometryEngine.formatDistance(distToStartM) else "—",
                            highlight = nearStart
                        )
                        MetricColumn("Time", GeometryEngine.formatDuration(elapsedMs))
                    }

                    HorizontalDivider(color = Color.Black.copy(alpha = 0.07f))

                    Text(
                        text = when {
                            isSimulating -> "Simulating GPS walk — watch the loop close automatically."
                            tapToWalkActive -> "Tap points on the map to build a shape or cross your trail."
                            active.trail.isEmpty() -> "Waiting for first GPS position…"
                            nearStart -> "Inside start zone — ready to close and claim."
                            else -> "Return near start or cross your path to auto-close."
                        },
                        fontSize = 12.sp,
                        color = MutedInk,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedIconButton(
                            onClick = { viewModel.discardSession() },
                            modifier = Modifier.size(46.dp),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Icon(Icons.Default.Delete, contentDescription = "Discard trail", tint = MutedInk)
                        }

                        if (!isSimulating) {
                            OutlinedButton(
                                onClick = { viewModel.toggleTapToWalk() },
                                modifier = Modifier.height(46.dp),
                                shape = RoundedCornerShape(12.dp),
                                colors = if (tapToWalkActive) {
                                    ButtonDefaults.outlinedButtonColors(containerColor = SlateInk, contentColor = Color.White)
                                } else {
                                    ButtonDefaults.outlinedButtonColors(contentColor = SlateInk)
                                }
                            ) {
                                Text(if (tapToWalkActive) "Tap On" else "Add Pts", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }

                        Button(
                            onClick = { viewModel.closeShapeManually() },
                            enabled = canClose,
                            modifier = Modifier.weight(1f).height(46.dp),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = SignalEmerald,
                                disabledContainerColor = Color(0xFFE5E5DF)
                            )
                        ) {
                            Text(
                                text = if (canClose) "Close & Claim Shape" else "Need 3+ Points",
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp
                            )
                        }
                    }
                }
            }
        }
    }

    // Territories & Settings Bottom Sheet
    if (showLedgerSheet) {
        ModalBottomSheet(
            onDismissRequest = { showLedgerSheet = false },
            containerColor = SurfaceWhite,
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ) {
            LedgerSheetContent(
                territories = territories,
                selectedId = selectedId,
                settings = settings,
                hasBackgroundPermission = hasBackgroundPermission,
                onSelectTerritory = { id ->
                    viewModel.selectTerritory(id)
                },
                onFocusTerritory = { territory ->
                    showLedgerSheet = false
                    viewModel.updateSettings { it.copy(followUser = false) }
                    scope.launch {
                        cameraPositionState.animate(
                            CameraUpdateFactory.newLatLngBounds(
                                GeometryEngine.computeBounds(territory.polygon),
                                120
                            )
                        )
                    }
                },
                onUpdateTerritory = { id, name, notes, colorHex ->
                    viewModel.updateTerritory(id, name, notes, colorHex)
                },
                onDeleteTerritory = { id -> viewModel.deleteTerritory(id) },
                onClearAll = { viewModel.clearAllTerritories() },
                onShareGeoJson = { subset -> viewModel.shareGeoJson(subset) },
                onUpdateSettings = { transform -> viewModel.updateSettings(transform) },
                onRequestBackgroundLocation = onRequestBackgroundLocation,
                onStartDemoLoop = {
                    showLedgerSheet = false
                    viewModel.startDemoLoop()
                },
                onOpenUrl = { url ->
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
            )
        }
    }
}

@Composable
private fun MetricColumn(label: String, value: String, highlight: Boolean = false) {
    Column {
        Text(text = label, fontSize = 11.sp, color = MutedInk)
        Text(
            text = value,
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = FontFamily.Monospace,
            color = if (highlight) SignalEmerald else SlateInk
        )
    }
}

@Composable
private fun LedgerSheetContent(
    territories: List<Territory>,
    selectedId: String?,
    settings: AppSettings,
    hasBackgroundPermission: Boolean,
    onSelectTerritory: (String?) -> Unit,
    onFocusTerritory: (Territory) -> Unit,
    onUpdateTerritory: (String, String?, String?, String?) -> Unit,
    onDeleteTerritory: (String) -> Unit,
    onClearAll: () -> Unit,
    onShareGeoJson: (List<Territory>?) -> Unit,
    onUpdateSettings: ((AppSettings) -> AppSettings) -> Unit,
    onRequestBackgroundLocation: () -> Unit,
    onStartDemoLoop: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    var activeTab by remember { mutableStateOf(0) } // 0 = Territories, 1 = Settings
    val selected = territories.firstOrNull { it.id == selectedId }
    var confirmClear by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 320.dp, max = 560.dp)
            .navigationBarsPadding()
            .padding(horizontal = 16.dp)
    ) {
        if (selected != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onSelectTerritory(null) }
                    .padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, modifier = Modifier.size(18.dp))
                Text("Territories", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            }
            HorizontalDivider(color = Color.Black.copy(alpha = 0.08f))
            Spacer(Modifier.height(12.dp))

            OutlinedTextField(
                value = selected.name,
                onValueChange = { onUpdateTerritory(selected.id, it, null, null) },
                label = { Text("Name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = "${selected.activity.label} · ${selected.closureMethod.label}",
                fontSize = 12.sp,
                color = MutedInk
            )
            Spacer(Modifier.height(14.dp))

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                MetricColumn("Area", GeometryEngine.formatArea(selected.areaM2))
                MetricColumn("Perimeter", GeometryEngine.formatDistance(selected.perimeterM))
                MetricColumn("Time", GeometryEngine.formatDuration(selected.durationMs))
                MetricColumn("Pace", GeometryEngine.formatPace(selected.perimeterM, selected.durationMs))
            }

            Spacer(Modifier.height(14.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TerritoryColors.ALL.forEach { opt ->
                    Box(
                        modifier = Modifier
                            .size(28.dp)
                            .clip(CircleShape)
                            .background(parseHex(opt.hex))
                            .then(
                                if (selected.colorHex == opt.hex) Modifier.border(2.5.dp, SlateInk, CircleShape)
                                else Modifier
                            )
                            .clickable { onUpdateTerritory(selected.id, null, null, opt.hex) }
                    )
                }
            }

            Spacer(Modifier.height(14.dp))
            OutlinedTextField(
                value = selected.notes,
                onValueChange = { onUpdateTerritory(selected.id, null, it, null) },
                label = { Text("Notes") },
                minLines = 2,
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { onFocusTerritory(selected) },
                    modifier = Modifier.weight(1f).height(44.dp),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SlateInk)
                ) {
                    Text("Center Map")
                }
                OutlinedIconButton(
                    onClick = { onShareGeoJson(listOf(selected)) },
                    modifier = Modifier.size(44.dp)
                ) {
                    Icon(Icons.Default.Share, contentDescription = "Share GeoJSON")
                }
                OutlinedIconButton(
                    onClick = { onDeleteTerritory(selected.id) },
                    modifier = Modifier.size(44.dp)
                ) {
                    Icon(Icons.Default.Delete, contentDescription = "Delete territory", tint = SignalCrimson)
                }
            }
            Spacer(Modifier.height(16.dp))
        } else {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(SoftTray)
                    .padding(2.dp)
            ) {
                listOf("Territories", "Settings").forEachIndexed { idx, label ->
                    val isActive = activeTab == idx
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (isActive) SurfaceWhite else Color.Transparent)
                            .clickable { activeTab = idx }
                            .padding(horizontal = 16.dp, vertical = 8.dp)
                    ) {
                        Text(
                            text = label,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (isActive) SlateInk else MutedInk
                        )
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            HorizontalDivider(color = Color.Black.copy(alpha = 0.08f))

            if (activeTab == 0) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    MetricColumn("Claimed", GeometryEngine.formatArea(territories.sumOf { it.areaM2 }))
                    MetricColumn("Loops", "${territories.size}")
                    MetricColumn("Distance", GeometryEngine.formatDistance(territories.sumOf { it.perimeterM }))
                }
                HorizontalDivider(color = Color.Black.copy(alpha = 0.06f))

                if (territories.isEmpty()) {
                    Column(modifier = Modifier.padding(vertical = 28.dp)) {
                        Text("No territory claimed yet", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "Start tracking, walk or run a closed loop, and your trail snaps shut to claim the area inside.",
                            fontSize = 13.sp,
                            color = MutedInk
                        )
                        Spacer(Modifier.height(14.dp))
                        Button(
                            onClick = onStartDemoLoop,
                            colors = ButtonDefaults.buttonColors(containerColor = SignalEmerald)
                        ) {
                            Text("Try Demo Loop")
                        }
                    }
                } else {
                    LazyColumn(modifier = Modifier.weight(1f)) {
                        items(territories, key = { it.id }) { item ->
                            val dateStr = remember(item.createdAt) {
                                SimpleDateFormat("MMM d", Locale.getDefault()).format(Date(item.createdAt))
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        onSelectTerritory(item.id)
                                        onFocusTerritory(item)
                                    }
                                    .padding(vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(12.dp)
                                        .clip(RoundedCornerShape(3.dp))
                                        .background(parseHex(item.colorHex))
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(item.name, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        "${item.activity.label} · ${GeometryEngine.formatDistance(item.perimeterM)} · $dateStr",
                                        fontSize = 12.sp,
                                        color = MutedInk
                                    )
                                }
                                Text(
                                    text = GeometryEngine.formatArea(item.areaM2),
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 12.sp,
                                    color = SlateInk
                                )
                            }
                            HorizontalDivider(color = Color.Black.copy(alpha = 0.05f))
                        }
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Always-on location", fontWeight = FontWeight.Medium, fontSize = 14.sp)
                                Text("Keep live GPS foreground service active.", fontSize = 12.sp, color = MutedInk)
                            }
                            Switch(
                                checked = settings.alwaysOnLocation,
                                onCheckedChange = { checked -> onUpdateSettings { it.copy(alwaysOnLocation = checked) } }
                            )
                        }
                    }
                    if (!hasBackgroundPermission) {
                        item {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = Color(0xFFFFFBEB),
                                border = BorderStroke(1.dp, Color(0xFFFDE68A))
                            ) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text(
                                        "Allow background location so loops keep tracking when your screen is locked.",
                                        fontSize = 12.sp,
                                        color = Color(0xFF78350F)
                                    )
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        text = "Open Location Settings",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = SlateInk,
                                        modifier = Modifier.clickable { onRequestBackgroundLocation() }
                                    )
                                }
                            }
                        }
                    }
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Auto-close loops", fontWeight = FontWeight.Medium, fontSize = 14.sp)
                                Text("Claim area on return to start or crossing trail.", fontSize = 12.sp, color = MutedInk)
                            }
                            Switch(
                                checked = settings.autoCloseLoops,
                                onCheckedChange = { checked -> onUpdateSettings { it.copy(autoCloseLoops = checked) } }
                            )
                        }
                    }
                    item {
                        Column {
                            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                                Text("Loop snap radius", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                Text("${settings.snapRadiusM} m", fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = MutedInk)
                            }
                            Slider(
                                value = settings.snapRadiusM.toFloat(),
                                onValueChange = { v -> onUpdateSettings { it.copy(snapRadiusM = v.toInt()) } },
                                valueRange = 10f..50f
                            )
                        }
                    }
                    item {
                        Column {
                            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                                Text("Max GPS inaccuracy filter", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                Text("±${settings.minAccuracyM} m", fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = MutedInk)
                            }
                            Slider(
                                value = settings.minAccuracyM.toFloat(),
                                onValueChange = { v -> onUpdateSettings { it.copy(minAccuracyM = v.toInt()) } },
                                valueRange = 15f..100f
                            )
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = { onShareGeoJson(null) },
                                enabled = territories.isNotEmpty(),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Export GeoJSON")
                            }
                            if (territories.isNotEmpty()) {
                                OutlinedButton(
                                    onClick = {
                                        if (confirmClear) {
                                            onClearAll()
                                            confirmClear = false
                                        } else {
                                            confirmClear = true
                                        }
                                    }
                                ) {
                                    Text(if (confirmClear) "Confirm" else "Clear All", color = SignalCrimson)
                                }
                            }
                        }
                    }
                    item {
                        Text(
                            text = "Uses Google Maps Platform. Location tracking is explicit and revocable anytime above.",
                            fontSize = 11.sp,
                            color = MutedInk
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                text = "Maps Terms",
                                fontSize = 11.sp,
                                color = SlateInk,
                                modifier = Modifier.clickable {
                                    onOpenUrl("https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio")
                                }
                            )
                            Text(
                                text = "Privacy Policy",
                                fontSize = 11.sp,
                                color = SlateInk,
                                modifier = Modifier.clickable {
                                    onOpenUrl("https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio")
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}
