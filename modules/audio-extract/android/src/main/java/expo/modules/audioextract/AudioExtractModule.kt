package expo.modules.audioextract

import android.net.Uri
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
  }
}
