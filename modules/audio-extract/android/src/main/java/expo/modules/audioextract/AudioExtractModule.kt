package expo.modules.audioextract

import android.net.Uri
import android.webkit.CookieManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class AudioExtractModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AudioExtract")

    // Decodes the audio track of a video/audio file and writes it as 16 kHz mono 16-bit PCM WAV,
    // the format Android's speech recognizer accepts for file transcription.
    AsyncFunction("extractWavAsync") { inputUri: String, outputUri: String, maxSeconds: Double ->
      val input = File(Uri.parse(inputUri).path ?: inputUri)
      val output = File(Uri.parse(outputUri).path ?: outputUri)
      val result = WavExtractor.extract(input, output, (maxSeconds * 1_000_000).toLong())
      mapOf(
        "uri" to Uri.fromFile(output).toString(),
        "durationMs" to result.durationMs,
        "sourceSampleRate" to result.sourceSampleRate,
        "sourceChannels" to result.sourceChannels,
      )
    }

    // Saves JPEG stills spread through the video, so one can be used as the recipe's photo.
    AsyncFunction("extractFramesAsync") { inputUri: String, outputDirUri: String, fractions: List<Double>, maxSize: Int ->
      val input = File(Uri.parse(inputUri).path ?: inputUri)
      val outputDir = File(Uri.parse(outputDirUri).path ?: outputDirUri)
      val (durationMs, frames) = FrameExtractor.extract(input, outputDir, fractions, maxSize)
      mapOf(
        "durationMs" to durationMs,
        "frames" to frames.map { mapOf("uri" to Uri.fromFile(it.file).toString(), "timeMs" to it.timeMs) },
      )
    }

    // The same, taking the exact frame at each moment: for frames close together, like one every second.
    AsyncFunction("extractExactFramesAsync") { inputUri: String, outputDirUri: String, fractions: List<Double>, maxSize: Int ->
      val input = File(Uri.parse(inputUri).path ?: inputUri)
      val outputDir = File(Uri.parse(outputDirUri).path ?: outputDirUri)
      val (durationMs, frames) = FrameExtractor.extract(input, outputDir, fractions, maxSize, exact = true)
      mapOf(
        "durationMs" to durationMs,
        "frames" to frames.map { mapOf("uri" to Uri.fromFile(it.file).toString(), "timeMs" to it.timeMs) },
      )
    }

    // Names of the cookies the app's browser holds for a site (including ones pages can't read),
    // used to tell whether the user is logged in to Instagram.
    Function("cookieNames") { url: String ->
      val raw = CookieManager.getInstance().getCookie(url) ?: ""
      raw.split(";").map { it.substringBefore("=").trim() }.filter { it.isNotEmpty() }
    }

    // Logs the app's browser out of every site.
    AsyncFunction("clearCookiesAsync") { promise: Promise ->
      val manager = CookieManager.getInstance()
      manager.removeAllCookies { removed ->
        manager.flush()
        promise.resolve(removed)
      }
    }.runOnQueue(Queues.MAIN)
  }
}
