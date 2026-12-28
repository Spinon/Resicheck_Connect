package com.resicheck.connect.demo

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.os.SystemClock
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.views.image.ReactImageView
import com.facebook.react.views.scroll.ReactScrollView
import java.util.WeakHashMap
import kotlin.math.abs

/** Test build only. Reads back what every ReactImageView draws, on every frame. */
class ImageIdentityQaPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(ImageIdentityQaModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class ImageIdentityQaModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context), Choreographer.FrameCallback {
  private class Last(val colour: IntArray, val streak: Int)
  private val expected = HashMap<String, IntArray>()
  private val last = WeakHashMap<View, Last>()
  private val rows = HashSet<String>()
  private val wrong = LinkedHashSet<String>()
  private var frames = 0
  private var images = 0
  private var transient = 0
  private var started = false
  private val bitmap = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888)
  private val pixels = IntArray(SIDE * SIDE)

  override fun getName() = "ImageIdentityQa"

  @ReactMethod fun expect(row: String, colour: ReadableArray) {
    val value = IntArray(3) { colour.getInt(it) }
    UiThreadUtil.runOnUiThread {
      expected[row] = value
      if (!started) { started = true; Choreographer.getInstance().postFrameCallback(this) }
    }
  }
  @ReactMethod fun reset() {
    UiThreadUtil.runOnUiThread { wrong.clear(); rows.clear(); last.clear(); frames = 0; images = 0; transient = 0 }
  }

  override fun doFrame(time: Long) {
    frames++
    each { view ->
      if (view is ReactImageView) {
        val where = placeOf(view)
        val want = where?.let { expected[it] }
        val seen = if (want == null) null else colourOf(view)
        if (where != null && want != null && seen != null) {
          images++; rows.add(where)
          if (near(seen, want)) last.remove(view)
          else {
            // A fade passes through other colours. A wrong photo holds one still.
            val before = last[view]
            val streak = if (before != null && (0..2).all { abs(before.colour[it] - seen[it]) <= 2 }) before.streak + 1 else 1
            last[view] = Last(seen, streak)
            if (streak == 1) transient++
            if (streak == 3) wrong.add("$where expected=${want.joinToString(",")} seen=${seen.joinToString(",")}")
          }
        }
      }
    }
    Choreographer.getInstance().postFrameCallback(this)
  }

  @ReactMethod fun scan(promise: Promise) = onUi(promise) {
    val out = Arguments.createArray()
    each { view ->
      val where = if (view is ReactImageView && view.getGlobalVisibleRect(Rect())) placeOf(view) else null
      val seen = if (where == null) null else colourOf(view)
      if (where != null && seen != null) out.pushMap(Arguments.createMap().apply {
        putString("where", where)
        putArray("colour", Arguments.createArray().apply { seen.forEach { pushInt(it) } })
      })
    }
    out
  }
  /** Every image view, including those that scan() rejects as unknown, empty or fading. */
  @ReactMethod fun describe(promise: Promise) = onUi(promise) {
    val out = Arguments.createArray()
    each { view ->
      if (view is ReactImageView) {
        val seen = colourOf(view)
        out.pushString("${view.contentDescription} at=${placeOf(view)} size=${view.width}x${view.height} colour=${seen?.joinToString(",")} alpha=${pixels.minOf { Color.alpha(it) }}..${pixels.maxOf { Color.alpha(it) }} visible=${view.getGlobalVisibleRect(Rect())} drawable=${view.drawable?.javaClass?.simpleName}")
      }
    }
    out
  }
  @ReactMethod fun stats(promise: Promise) = onUi(promise) {
    Arguments.createMap().apply {
      putInt("frames", frames); putInt("images", images); putInt("rows", rows.size); putInt("transient", transient)
      putArray("wrong", Arguments.createArray().apply { wrong.take(20).forEach { pushString(it) } })
    }
  }
  @ReactMethod fun rowOnScreen(row: String, promise: Promise) = onUi(promise) { find { tagOf(it) == row } != null }
  @ReactMethod fun tapRow(row: String, promise: Promise) = onUi(promise) {
    tap(find { it is ReactImageView && placeOf(it) == row })
  }
  @ReactMethod fun tapLabel(label: String, promise: Promise) = onUi(promise) {
    tap(find { it.contentDescription?.toString() == label && it.isEnabled })
  }
  @ReactMethod fun fling(velocity: Double, promise: Promise) = onUi(promise) {
    val list = find { tagOf(it) == "recent-conversation-list" && it is ReactScrollView } as? ReactScrollView
    list?.fling(velocity.toInt())
    list != null
  }

  private fun onUi(promise: Promise, action: () -> Any?) {
    UiThreadUtil.runOnUiThread {
      try { promise.resolve(action()) } catch (e: Throwable) { promise.reject("IMAGE_QA", e.toString()) }
    }
  }
  private fun each(action: (View) -> Unit) {
    fun walk(view: View) {
      action(view)
      if (view is ViewGroup) for (i in 0 until view.childCount) walk(view.getChildAt(i))
    }
    WindowInspector.getGlobalWindowViews().forEach { walk(it) }
  }
  private fun find(match: (View) -> Boolean): View? {
    var found: View? = null
    each { if (match(it) && it.isShown && it.getGlobalVisibleRect(Rect())) found = it }
    return found
  }
  private fun tap(view: View?): Boolean {
    val visible = Rect()
    if (view == null || !view.getGlobalVisibleRect(visible)) return false
    val root = view.rootView
    val at = SystemClock.uptimeMillis()
    for ((action, delay) in listOf(MotionEvent.ACTION_DOWN to 0L, MotionEvent.ACTION_UP to 40L)) {
      val event = MotionEvent.obtain(at, at + delay, action, visible.exactCenterX(), visible.exactCenterY(), 0)
      root.dispatchTouchEvent(event); event.recycle()
    }
    return true
  }
  private fun tagOf(view: View) = view.getTag(com.facebook.react.R.id.react_test_id) as? String
  private fun placeOf(view: View): String? {
    // The composer wrapper has no view of its own on Android; its picture has a label.
    if (view.contentDescription == "Imagem local, não enviada") return "image-composer-active"
    var at: View? = view
    while (at != null) {
      val tag = tagOf(at)
      if (tag != null && (tag.startsWith("recent-message-") || tag == "image-composer-active" || tag == "image-preview-viewport")) return tag
      at = at.parent as? View
    }
    return null
  }
  /** Average colour of the middle of the picture, or null while it is empty or fading in. */
  private fun colourOf(view: View): IntArray? {
    if (view.width < 24 || view.height < 24) return null
    bitmap.eraseColor(Color.TRANSPARENT)
    val canvas = Canvas(bitmap)
    canvas.scale(SIDE * 2f / view.width, SIDE * 2f / view.height)
    canvas.translate(-view.width / 4f, -view.height / 4f)
    view.draw(canvas)
    bitmap.getPixels(pixels, 0, SIDE, 0, 0, SIDE, SIDE)
    if (pixels.any { Color.alpha(it) < 250 }) return null
    return intArrayOf(pixels.sumOf { Color.red(it) } / pixels.size, pixels.sumOf { Color.green(it) } / pixels.size, pixels.sumOf { Color.blue(it) } / pixels.size)
  }
  private fun near(a: IntArray, b: IntArray) = (0..2).all { abs(a[it] - b[it]) <= 14 }
  private companion object { const val SIDE = 12 }
}
