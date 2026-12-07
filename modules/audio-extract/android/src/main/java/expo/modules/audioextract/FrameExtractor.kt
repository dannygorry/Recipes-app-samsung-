package expo.modules.audioextract

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.os.Build
import java.io.File
import java.io.FileOutputStream

object FrameExtractor {
  data class Frame(val file: File, val timeMs: Long)

  // Saves JPEG stills at the given fractions of the video's length (0.0-1.0),
  // scaled so the longest side is at most `maxSize` pixels. `exact` takes the exact frame at each moment
  // (slower) instead of the nearest keyframe, so stills close together aren't repeats.
  fun extract(
    input: File,
    outputDir: File,
    fractions: List<Double>,
    maxSize: Int,
    exact: Boolean = false,
  ): Pair<Long, List<Frame>> {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(input.absolutePath)
      val durationMs =
        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
      if (durationMs <= 0L) return Pair(0L, emptyList())
      outputDir.mkdirs()
      val stamp = System.currentTimeMillis()
      val frames = mutableListOf<Frame>()
      fractions.forEachIndexed { i, fraction ->
        val timeMs = (durationMs * fraction.coerceIn(0.0, 1.0)).toLong().coerceAtMost(durationMs - 1)
        val bitmap = frameAt(retriever, timeMs * 1000, maxSize, exact) ?: return@forEachIndexed
        val file = File(outputDir, "frame-$stamp-$i.jpg")
        FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }
        bitmap.recycle()
        frames.add(Frame(file, timeMs))
      }
      return Pair(durationMs, frames)
    } finally {
      retriever.release()
    }
  }

  private fun frameAt(retriever: MediaMetadataRetriever, timeUs: Long, maxSize: Int, exact: Boolean): Bitmap? {
    val option = if (exact) MediaMetadataRetriever.OPTION_CLOSEST else MediaMetadataRetriever.OPTION_CLOSEST_SYNC
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      return retriever.getScaledFrameAtTime(timeUs, option, maxSize, maxSize)
    }
    val full = retriever.getFrameAtTime(timeUs, option) ?: return null
    val scale = maxSize.toFloat() / maxOf(full.width, full.height)
    if (scale >= 1f) return full
    val scaled = Bitmap.createScaledBitmap(full, (full.width * scale).toInt(), (full.height * scale).toInt(), true)
    full.recycle()
    return scaled
  }
}
