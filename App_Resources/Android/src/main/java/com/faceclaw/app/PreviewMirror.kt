package com.faceclaw.app

import android.graphics.Bitmap

/** The phone's mirror of the glasses' screen: a new bitmap only when it would look different from the last one. */
class PreviewMirror {
    private var lastGray: ByteArray? = null
    private var lastLook: List<Any>? = null

    /**
     * [composite] as a bitmap, or null when [onlyIfChanged] and the last one made here shows the
     * same. A [cropWidth] of 0 shows the whole screen.
     */
    @Synchronized
    fun bitmap(composite: SurfaceCompositor.Composite, brightenGamma: Double, green: Boolean,
               cropX: Int, cropY: Int, cropWidth: Int, cropHeight: Int, onlyIfChanged: Boolean): Bitmap? {
        val look = listOf<Any>(composite.width, composite.height, brightenGamma, green, cropX, cropY, cropWidth, cropHeight)
        if (onlyIfChanged && look == lastLook && lastGray?.contentEquals(composite.gray) == true) return null
        lastGray = composite.gray
        lastLook = look
        return if (cropWidth == 0) PreviewBitmapUtil.fromGray(composite.gray, composite.width, composite.height, brightenGamma, green)
            else PreviewBitmapUtil.fromGray(composite.gray, composite.width, composite.height, brightenGamma, green,
                cropX, cropY, cropWidth, cropHeight)
    }
}
