package io.github.wisdomkm.flowbook

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.turbomodule.core.interfaces.TurboModule
import java.io.ByteArrayOutputStream
import java.io.File

class FlowPdfModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext),
  TurboModule {
  override fun getName(): String = NAME

  @ReactMethod
  fun getPageCount(uriString: String, promise: Promise) {
    try {
      openPdf(uriString).use { opened ->
        promise.resolve(opened.renderer.pageCount)
      }
    } catch (error: Exception) {
      promise.reject("pdf_open_failed", "打不开这份 PDF。", error)
    }
  }

  @ReactMethod
  fun renderPageToJpegBase64(uriString: String, pageNumber: Int, promise: Promise) {
    try {
      openPdf(uriString).use { opened ->
        val count = opened.renderer.pageCount
        if (pageNumber < 1 || pageNumber > count) {
          promise.reject("pdf_page_rejected", "页码超出范围。")
          return@use
        }
        var page: PdfRenderer.Page? = null
        var bitmap: Bitmap? = null
        try {
          page = opened.renderer.openPage(pageNumber - 1)
          val srcWidth = page.width.coerceAtLeast(1)
          val srcHeight = page.height.coerceAtLeast(1)
          val scale = MAX_EDGE.toFloat() / maxOf(srcWidth, srcHeight).toFloat()
          val destWidth = maxOf(1, (srcWidth * scale).toInt())
          val destHeight = maxOf(1, (srcHeight * scale).toInt())
          val rendered = Bitmap.createBitmap(destWidth, destHeight, Bitmap.Config.ARGB_8888)
          bitmap = rendered
          rendered.eraseColor(Color.WHITE)
          page.render(rendered, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          val stream = ByteArrayOutputStream()
          if (!rendered.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, stream)) {
            promise.reject("pdf_render_failed", "这一页没有渲染出来。")
            return@use
          }
          promise.resolve(Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP))
        } finally {
          bitmap?.recycle()
          page?.close()
        }
      }
    } catch (error: Exception) {
      promise.reject("pdf_render_failed", "这一页没有渲染出来。", error)
    }
  }

  private fun openReadOnly(uriString: String): ParcelFileDescriptor {
    val parsed = Uri.parse(uriString)
    if (parsed.scheme == "content") {
      return reactApplicationContext.contentResolver.openFileDescriptor(parsed, "r")
        ?: throw IllegalArgumentException("empty descriptor")
    }
    val path = if (parsed.scheme == "file") parsed.path ?: uriString else uriString
    return ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
  }

  private fun openPdf(uriString: String): OpenedPdf {
    val descriptor = openReadOnly(uriString)
    try {
      return OpenedPdf(PdfRenderer(descriptor), descriptor)
    } catch (error: Exception) {
      descriptor.close()
      throw error
    }
  }

  private class OpenedPdf(
    val renderer: PdfRenderer,
    private val descriptor: ParcelFileDescriptor,
  ) : AutoCloseable {
    override fun close() {
      try {
        renderer.close()
      } catch (_: RuntimeException) {
        // PdfRenderer 关闭时会连带关掉只读描述符。
      }
      try {
        descriptor.close()
      } catch (_: RuntimeException) {
        // 描述符已被渲染器关闭时再关一次，不改原 PDF 字节。
      }
    }
  }

  companion object {
    const val NAME = "FlowPdfModule"
    private const val MAX_EDGE = 1440
    private const val JPEG_QUALITY = 78
  }
}
