package com.margelo.nitro.app.pdfviewer

import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.view.ViewGroup
import android.widget.ImageView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import java.io.File

/**
 * Host view for the PdfViewer spec: a [RecyclerView] of page [ImageView]s,
 * each bound lazily by rendering that page with [PdfRenderer] at the
 * view's display width. Size comes from the layout prop (no intrinsic
 * measure, like HybridNavigationStack's ViewState without a Measure).
 *
 * Page rendering happens synchronously on bind (main thread): PdfRenderer
 * is single-threaded per instance, so this keeps locking trivial at the
 * cost of jank while a page first scrolls into view. TODO: move rendering
 * to a background executor with a lock around the renderer if long PDFs
 * feel slow.
 */
class HybridPdfViewer
private constructor(
  private val recyclerView: RecyclerView,
  override val nativeState: ViewState,
) : HybridPdfViewerSpec(), NativeView, ViewOperations by nativeState {
  private var descriptor: ParcelFileDescriptor? = null
  private var renderer: PdfRenderer? = null

  private val adapter = PageAdapter()

  init {
    nativeState.bind(this)
    recyclerView.layoutManager = LinearLayoutManager(AndroidHost.context)
    recyclerView.setHasFixedSize(true)
    recyclerView.adapter = adapter
  }

  override var uri: String? = null
    set(value) {
      if (field == value) return
      field = value
      loadDocument(value)
    }

  private fun loadDocument(uri: String?) {
    closeRenderer()
    adapter.pageCount = 0
    adapter.notifyDataSetChanged()
    if (uri.isNullOrEmpty()) return
    val parsed = Uri.parse(uri)
    val opened =
      try {
        when (parsed.scheme) {
          "content" -> AndroidHost.context.contentResolver.openFileDescriptor(parsed, "r")
          else -> {
            val path = if (parsed.scheme == "file") parsed.path else uri
            if (path.isNullOrEmpty()) null else ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
          }
        }
      } catch (e: Exception) {
        null
      } ?: return
    descriptor = opened
    renderer =
      try {
        PdfRenderer(opened)
      } catch (e: Exception) {
        closeRenderer()
        return
      }
    adapter.pageCount = renderer?.pageCount ?: 0
    adapter.notifyDataSetChanged()
  }

  private fun closeRenderer() {
    try {
      renderer?.close()
    } catch (_: Exception) {
    }
    renderer = null
    try {
      descriptor?.close()
    } catch (_: Exception) {
    }
    descriptor = null
  }

  /** Renders [position] at [widthPx] display width; null when out of range. */
  private fun renderPage(position: Int, widthPx: Int): Bitmap? {
    val current = renderer ?: return null
    if (position < 0 || position >= current.pageCount) return null
    val page = current.openPage(position)
    try {
      val width = if (widthPx > 0) widthPx else AndroidHost.context.resources.displayMetrics.widthPixels
      val scale = width.toFloat() / page.width.coerceAtLeast(1)
      val height = (page.height * scale).toInt().coerceAtLeast(1)
      val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
      page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
      return bitmap
    } catch (e: Exception) {
      return null
    } finally {
      page.close()
    }
  }

  private inner class PageAdapter : RecyclerView.Adapter<PageHolder>() {
    var pageCount: Int = 0

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): PageHolder {
      val imageView =
        ImageView(parent.context).apply {
          layoutParams =
            ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
          scaleType = ImageView.ScaleType.FIT_CENTER
          adjustViewBounds = true
        }
      return PageHolder(imageView)
    }

    override fun onBindViewHolder(holder: PageHolder, position: Int) {
      holder.recycleBitmap()
      val widthPx = recyclerView.width
      val bitmap = renderPage(position, widthPx)
      holder.imageView.setImageBitmap(bitmap)
      holder.bitmap = bitmap
    }

    override fun onViewRecycled(holder: PageHolder) {
      holder.recycleBitmap()
      holder.imageView.setImageBitmap(null)
    }

    override fun getItemCount(): Int = pageCount
  }

  private class PageHolder(val imageView: ImageView) : RecyclerView.ViewHolder(imageView) {
    var bitmap: Bitmap? = null

    fun recycleBitmap() {
      bitmap?.recycle()
      bitmap = null
    }
  }

  companion object : HybridPdfViewerSpec.Companion {
    override fun constructor(): HybridPdfViewer {
      val recyclerView = RecyclerView(AndroidHost.context)
      return HybridPdfViewer(recyclerView, ViewState(recyclerView))
    }
  }
}
