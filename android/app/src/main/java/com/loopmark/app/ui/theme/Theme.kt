package com.loopmark.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val StoneCanvas = Color(0xFFF6F6F3)
val SurfaceWhite = Color(0xFFFFFFFF)
val SoftTray = Color(0xFFF1F1EC)
val SlateInk = Color(0xFF111827)
val MutedInk = Color(0xFF52525B)
val SignalEmerald = Color(0xFF0E9F6E)
val SignalAmber = Color(0xFFD97706)
val SignalCrimson = Color(0xFFDC2626)

private val LightColors = lightColorScheme(
    primary = SignalEmerald,
    onPrimary = Color.White,
    secondary = SlateInk,
    onSecondary = Color.White,
    background = StoneCanvas,
    onBackground = SlateInk,
    surface = SurfaceWhite,
    onSurface = SlateInk,
    surfaceVariant = SoftTray,
    onSurfaceVariant = MutedInk,
    error = SignalCrimson,
    onError = Color.White
)

@Composable
fun LoopmarkTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightColors,
        content = content
    )
}
