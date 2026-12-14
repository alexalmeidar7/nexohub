@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)

package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusProperties
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties

/** Compose performs directional search against the actual laid-out focus targets.
 * Ordinary routes no longer force a stale requester. Keep explicit cancellation
 * boundaries, canFocus, entry/exit, and special scroll/seek/modal behavior.
 */
internal fun Modifier.r24SpatialFocusProperties(legacy: FocusProperties.() -> Unit): Modifier = focusProperties {
    legacy()
    if(left != FocusRequester.Cancel) left=FocusRequester.Default
    if(right != FocusRequester.Cancel) right=FocusRequester.Default
    if(up != FocusRequester.Cancel) up=FocusRequester.Default
    if(down != FocusRequester.Cancel) down=FocusRequester.Default
}
