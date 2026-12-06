package expo.modules.audioextract

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

object WavExtractor {
  const val TARGET_RATE = 16_000
  private const val TIMEOUT_US = 10_000L

  data class Result(val durationMs: Long, val sourceSampleRate: Int, val sourceChannels: Int)

  class NoAudioTrackException : Exception("This video has no audio track.")

  fun extract(input: File, output: File, maxDurationUs: Long): Result {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      extractor.setDataSource(input.absolutePath)
      val trackIndex = (0 until extractor.trackCount).firstOrNull {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      } ?: throw NoAudioTrackException()
      extractor.selectTrack(trackIndex)
      val inputFormat = extractor.getTrackFormat(trackIndex)
      val mime = inputFormat.getString(MediaFormat.KEY_MIME)!!

      var sampleRate = inputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      var channels = inputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      var pcmFloat = false

      val decoder = MediaCodec.createDecoderByType(mime)
      codec = decoder
      decoder.configure(inputFormat, null, null, 0)
      decoder.start()

      val writer = WavWriter(output)
      val resampler = Resampler(sampleRate, TARGET_RATE, writer)
      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var outputDone = false

      while (!outputDone) {
        if (!inputDone) {
          val inIndex = decoder.dequeueInputBuffer(TIMEOUT_US)
          if (inIndex >= 0) {
            val buffer = decoder.getInputBuffer(inIndex)!!
            val size = extractor.readSampleData(buffer, 0)
            val time = extractor.sampleTime
            if (size < 0 || time > maxDurationUs) {
              decoder.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              decoder.queueInputBuffer(inIndex, 0, size, time, 0)
              extractor.advance()
            }
          }
        }

        val outIndex = decoder.dequeueOutputBuffer(info, TIMEOUT_US)
        when {
          outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
            val format = decoder.outputFormat
            sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            pcmFloat = format.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
              format.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
            resampler.setSourceRate(sampleRate)
          }
          outIndex >= 0 -> {
            if (info.size > 0) {
              val buffer = decoder.getOutputBuffer(outIndex)!!
              buffer.position(info.offset)
              buffer.limit(info.offset + info.size)
              feedMono(buffer.slice().order(ByteOrder.nativeOrder()), channels, pcmFloat, resampler)
            }
            decoder.releaseOutputBuffer(outIndex, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
          }
        }
      }

      writer.close()
      return Result(writer.sampleCount * 1000L / TARGET_RATE, sampleRate, channels)
    } catch (e: Exception) {
      output.delete()
      throw e
    } finally {
      try {
        codec?.stop()
      } catch (_: Exception) {
      }
      codec?.release()
      extractor.release()
    }
  }

  // Mixes interleaved PCM frames down to mono and hands them to the resampler.
  private fun feedMono(buffer: ByteBuffer, channels: Int, pcmFloat: Boolean, resampler: Resampler) {
    val ch = channels.coerceAtLeast(1)
    if (pcmFloat) {
      val floats = buffer.asFloatBuffer()
      val frames = floats.remaining() / ch
      for (f in 0 until frames) {
        var sum = 0f
        for (c in 0 until ch) sum += floats.get(f * ch + c)
        resampler.push(sum / ch)
      }
    } else {
      val shorts = buffer.asShortBuffer()
      val frames = shorts.remaining() / ch
      for (f in 0 until frames) {
        var sum = 0f
        for (c in 0 until ch) sum += shorts.get(f * ch + c) / 32768f
        resampler.push(sum / ch)
      }
    }
  }

  // Linear-interpolation resampler that streams output samples to the writer.
  internal class Resampler(sourceRate: Int, private val targetRate: Int, private val writer: WavWriter) {
    private var step = sourceRate.toDouble() / targetRate // source samples per output sample
    private var nextPos = 0.0 // position of the next output sample, in source samples
    private var index = -1L // index of `current` in source samples
    private var previous = 0f
    private var current = 0f

    fun setSourceRate(rate: Int) {
      step = rate.toDouble() / targetRate
    }

    fun push(sample: Float) {
      previous = current
      current = sample
      index++
      if (index == 0L) return
      while (nextPos <= index) {
        val t = (nextPos - (index - 1)).toFloat()
        writer.write(previous + (current - previous) * t)
        nextPos += step
      }
    }
  }

  // Writes 16-bit mono PCM WAV, filling in the header sizes on close.
  internal class WavWriter(private val file: File) {
    private val out = BufferedOutputStream(FileOutputStream(file), 64 * 1024)
    var sampleCount = 0L
      private set

    init {
      out.write(ByteArray(44)) // header placeholder
    }

    fun write(sample: Float) {
      val v = (sample.coerceIn(-1f, 1f) * 32767f).toInt()
      out.write(v and 0xff)
      out.write((v shr 8) and 0xff)
      sampleCount++
    }

    fun close() {
      out.close()
      val dataBytes = sampleCount * 2
      val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
      header.put("RIFF".toByteArray())
      header.putInt((36 + dataBytes).toInt())
      header.put("WAVE".toByteArray())
      header.put("fmt ".toByteArray())
      header.putInt(16) // PCM fmt chunk size
      header.putShort(1) // PCM
      header.putShort(1) // mono
      header.putInt(TARGET_RATE)
      header.putInt(TARGET_RATE * 2) // byte rate
      header.putShort(2) // block align
      header.putShort(16) // bits per sample
      header.put("data".toByteArray())
      header.putInt(dataBytes.toInt())
      RandomAccessFile(file, "rw").use { raf ->
        raf.seek(0)
        raf.write(header.array())
      }
    }
  }
}
