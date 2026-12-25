package tr.com.akdagelektronik.admin

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class BarcodeScannerActivity : AppCompatActivity() {

  companion object {
    const val EXTRA_TITLE = "extra_title"
    const val EXTRA_BARCODE = "extra_barcode"
    const val EXTRA_MANUAL = "extra_manual"
  }

  private lateinit var previewView: PreviewView
  private lateinit var torchButton: TextView
  private lateinit var zoomButton: TextView
  private lateinit var statusText: TextView

  private var camera: Camera? = null
  private var torchOn = false
  private var zoomed = false
  private lateinit var cameraExecutor: ExecutorService
  private var barcodeScanner: BarcodeScanner? = null
  private val handled = AtomicBoolean(false)

  private val permissionLauncher =
    registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      if (granted) {
        statusText.visibility = View.GONE
        startCamera()
      } else {
        showStatus("Kamera izni verilmedi. Ayarlardan izin verebilir veya 'Elle Yaz' ile devam edebilirsiniz.")
      }
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val title = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "Barkod Okut"
    setContentView(buildUi(title))

    cameraExecutor = Executors.newSingleThreadExecutor()
    try {
      val options = BarcodeScannerOptions.Builder()
        .setBarcodeFormats(
          Barcode.FORMAT_EAN_13,
          Barcode.FORMAT_EAN_8,
          Barcode.FORMAT_CODE_128,
          Barcode.FORMAT_CODE_39,
          Barcode.FORMAT_CODE_93,
          Barcode.FORMAT_UPC_A,
          Barcode.FORMAT_UPC_E,
          Barcode.FORMAT_ITF,
          Barcode.FORMAT_CODABAR,
          Barcode.FORMAT_QR_CODE
        )
        .build()
      barcodeScanner = BarcodeScanning.getClient(options)
    } catch (e: Exception) {
      showStatus("Barkod motoru başlatılamadı: ${e.localizedMessage ?: "Bilinmeyen hata"}. 'Elle Yaz' ile devam edebilirsiniz.")
    }

    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
      == PackageManager.PERMISSION_GRANTED
    ) {
      startCamera()
    } else {
      permissionLauncher.launch(Manifest.permission.CAMERA)
    }
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value.toFloat(),
      resources.displayMetrics
    ).toInt()

  private fun pillDrawable(fillColor: Int, strokeColor: Int = Color.argb(40, 255, 255, 255)): GradientDrawable =
    GradientDrawable().apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadius = dp(12).toFloat()
      setColor(fillColor)
      setStroke(dp(1), strokeColor)
    }

  @SuppressLint("ClickableViewAccessibility")
  private fun buildUi(title: String): View {
    val root = FrameLayout(this).apply {
      setBackgroundColor(Color.BLACK)
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    }

    // TextureView (COMPATIBLE) eliminates Samsung One UI SurfaceView black-screen issues
    previewView = PreviewView(this).apply {
      implementationMode = PreviewView.ImplementationMode.COMPATIBLE
      scaleType = PreviewView.ScaleType.FILL_CENTER
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
      setOnTouchListener { _, event ->
        if (event.action == MotionEvent.ACTION_UP) {
          val cam = camera ?: return@setOnTouchListener false
          val point = meteringPointFactory.createPoint(event.x, event.y)
          val action = FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE)
            .build()
          try {
            cam.cameraControl.startFocusAndMetering(action)
          } catch (_: Exception) {
          }
        }
        true
      }
    }
    root.addView(previewView)

    // Semi-transparent mask with centered horizontal barcode window + red laser line
    val overlay = ScanFrameOverlayView(this).apply {
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
    }
    root.addView(overlay)

    // Helper / Error status text
    statusText = TextView(this).apply {
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      gravity = Gravity.CENTER
      setPadding(dp(20), dp(14), dp(20), dp(14))
      background = pillDrawable(Color.argb(210, 20, 20, 24), Color.argb(90, 245, 158, 11))
      visibility = View.GONE
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.CENTER
      ).apply {
        leftMargin = dp(24)
        rightMargin = dp(24)
      }
    }
    root.addView(statusText)

    // Hint label under scan box
    val hint = TextView(this).apply {
      text = "Barkodu kırmızı çizginin hizasına getirin • Odaklamak için dokunun"
      setTextColor(Color.argb(210, 255, 255, 255))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      gravity = Gravity.CENTER
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.BOTTOM
      ).apply {
        bottomMargin = dp(112)
        leftMargin = dp(20)
        rightMargin = dp(20)
      }
    }
    root.addView(hint)

    // Top bar
    val topBar = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setBackgroundColor(Color.argb(170, 0, 0, 0))
      setPadding(dp(16), dp(14), dp(16), dp(14))
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.TOP
      )
    }

    val titleView = TextView(this).apply {
      text = title.uppercase()
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.DEFAULT_BOLD
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }

    val closeButton = TextView(this).apply {
      text = "✕"
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      gravity = Gravity.CENTER
      background = pillDrawable(Color.argb(90, 255, 255, 255))
      layoutParams = LinearLayout.LayoutParams(dp(42), dp(42))
      setOnClickListener {
        setResult(Activity.RESULT_CANCELED)
        finish()
      }
    }

    topBar.addView(titleView)
    topBar.addView(closeButton)
    root.addView(topBar)

    // Bottom bar
    val bottomBar = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.argb(175, 0, 0, 0))
      setPadding(dp(16), dp(14), dp(16), dp(18))
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.BOTTOM
      )
    }

    torchButton = TextView(this).apply {
      text = "Flaş"
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      background = pillDrawable(Color.argb(80, 255, 255, 255))
      setPadding(dp(18), dp(12), dp(18), dp(12))
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { rightMargin = dp(10) }
      setOnClickListener { toggleTorch() }
    }

    zoomButton = TextView(this).apply {
      text = "1x"
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      background = pillDrawable(Color.argb(80, 255, 255, 255))
      setPadding(dp(18), dp(12), dp(18), dp(12))
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { rightMargin = dp(10) }
      setOnClickListener { toggleZoom() }
    }

    val manualButton = TextView(this).apply {
      text = "Elle Yaz"
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      background = pillDrawable(Color.parseColor("#DC2626"), Color.parseColor("#EF4444"))
      setPadding(dp(20), dp(12), dp(20), dp(12))
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
      setOnClickListener {
        val data = Intent().apply { putExtra(EXTRA_MANUAL, true) }
        setResult(Activity.RESULT_OK, data)
        finish()
      }
    }

    bottomBar.addView(torchButton)
    bottomBar.addView(zoomButton)
    bottomBar.addView(manualButton)
    root.addView(bottomBar)

    // Safe system bar insets
    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      topBar.setPadding(dp(16), bars.top + dp(10), dp(16), dp(12))
      bottomBar.setPadding(dp(16), dp(12), dp(16), bars.bottom + dp(14))
      (hint.layoutParams as FrameLayout.LayoutParams).bottomMargin = bars.bottom + dp(88)
      hint.requestLayout()
      insets
    }

    return root
  }

  private fun showStatus(msg: String) {
    runOnUiThread {
      statusText.text = msg
      statusText.visibility = View.VISIBLE
    }
  }

  @OptIn(ExperimentalGetImage::class)
  private fun startCamera() {
    val cameraProviderFuture = ProcessCameraProvider.getInstance(this)
    cameraProviderFuture.addListener({
      try {
        val cameraProvider = cameraProviderFuture.get()
        val preview = Preview.Builder().build().also {
          it.surfaceProvider = previewView.surfaceProvider
        }

        val imageAnalysis = ImageAnalysis.Builder()
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .build()

        imageAnalysis.setAnalyzer(cameraExecutor) { imageProxy ->
          if (handled.get()) {
            imageProxy.close()
            return@setAnalyzer
          }
          val mediaImage = imageProxy.image
          if (mediaImage == null) {
            imageProxy.close()
            return@setAnalyzer
          }
          val scanner = barcodeScanner
          if (scanner == null) {
            imageProxy.close()
            return@setAnalyzer
          }
          val inputImage = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
          scanner.process(inputImage)
            .addOnSuccessListener { barcodes ->
              if (handled.get()) return@addOnSuccessListener
              val match = barcodes
                .firstOrNull { !it.rawValue.isNullOrBlank() }
                ?.rawValue
                ?.trim()
              if (!match.isNullOrEmpty() && handled.compareAndSet(false, true)) {
                onBarcodeFound(match)
              }
            }
            .addOnCompleteListener {
              imageProxy.close()
            }
        }

        cameraProvider.unbindAll()
        val boundCamera = cameraProvider.bindToLifecycle(
          this,
          CameraSelector.DEFAULT_BACK_CAMERA,
          preview,
          imageAnalysis
        )
        camera = boundCamera

        runOnUiThread {
          torchButton.visibility =
            if (boundCamera.cameraInfo.hasFlashUnit()) View.VISIBLE else View.GONE
          val maxZoom = boundCamera.cameraInfo.zoomState.value?.maxZoomRatio ?: 1f
          zoomButton.visibility = if (maxZoom > 1.2f) View.VISIBLE else View.GONE
        }
      } catch (e: Exception) {
        showStatus("Kamera açılamadı: ${e.localizedMessage ?: "Bilinmeyen hata"}")
      }
    }, ContextCompat.getMainExecutor(this))
  }

  private fun toggleTorch() {
    val cam = camera ?: return
    if (!cam.cameraInfo.hasFlashUnit()) return
    torchOn = !torchOn
    cam.cameraControl.enableTorch(torchOn)
    torchButton.text = if (torchOn) "Flaş Açık" else "Flaş"
    torchButton.background = if (torchOn) {
      pillDrawable(Color.argb(190, 217, 119, 6), Color.parseColor("#F59E0B"))
    } else {
      pillDrawable(Color.argb(80, 255, 255, 255))
    }
  }

  private fun toggleZoom() {
    val cam = camera ?: return
    val maxZoom = cam.cameraInfo.zoomState.value?.maxZoomRatio ?: 2f
    zoomed = !zoomed
    val target = if (zoomed) 2f.coerceAtMost(maxZoom) else 1f
    cam.cameraControl.setZoomRatio(target)
    zoomButton.text = if (zoomed) "${String.format("%.1f", target).replace(".0", "")}x" else "1x"
    zoomButton.background = if (zoomed) {
      pillDrawable(Color.argb(180, 14, 165, 233), Color.parseColor("#38BDF8"))
    } else {
      pillDrawable(Color.argb(80, 255, 255, 255))
    }
  }

  private fun vibrateShort() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
        vm?.defaultVibrator?.vibrate(
          VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE)
        )
      } else {
        @Suppress("DEPRECATION")
        val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          v?.vibrate(VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE))
        } else {
          @Suppress("DEPRECATION")
          v?.vibrate(60)
        }
      }
    } catch (_: Exception) {
    }
  }

  private fun onBarcodeFound(code: String) {
    vibrateShort()
    runOnUiThread {
      val data = Intent().apply { putExtra(EXTRA_BARCODE, code) }
      setResult(Activity.RESULT_OK, data)
      finish()
    }
  }

  override fun onDestroy() {
    super.onDestroy()
    try {
      cameraExecutor.shutdown()
    } catch (_: Exception) {
    }
    try {
      barcodeScanner?.close()
    } catch (_: Exception) {
    }
  }

  private class ScanFrameOverlayView(context: Context) : View(context) {
    private val maskPaint = Paint().apply {
      color = Color.argb(145, 0, 0, 0)
      style = Paint.Style.FILL
    }
    private val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.argb(110, 255, 255, 255)
      style = Paint.Style.STROKE
      strokeWidth = 3f
    }
    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      style = Paint.Style.STROKE
      strokeWidth = 9f
      strokeCap = Paint.Cap.ROUND
    }
    private val laserPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.argb(225, 239, 68, 68)
      style = Paint.Style.STROKE
      strokeWidth = 5f
    }
    private val boxRect = RectF()

    init {
      setLayerType(LAYER_TYPE_SOFTWARE, null)
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val w = width.toFloat()
      val h = height.toFloat()
      val boxW = w * 0.82f
      val boxH = (h * 0.34f).coerceAtMost(boxW * 0.62f).coerceAtLeast(220f)
      val left = (w - boxW) / 2f
      val top = (h - boxH) / 2f - h * 0.03f
      boxRect.set(left, top, left + boxW, top + boxH)

      val radius = 28f
      canvas.drawRect(0f, 0f, w, h, maskPaint)
      canvas.drawRoundRect(boxRect, radius, radius, clearPaint)
      canvas.drawRoundRect(boxRect, radius, radius, borderPaint)

      // Corner brackets
      val len = 46f
      val r = boxRect.right
      val b = boxRect.bottom
      // Top-left
      canvas.drawLine(left, top + len, left, top + 6f, cornerPaint)
      canvas.drawLine(left + 6f, top, left + len, top, cornerPaint)
      // Top-right
      canvas.drawLine(r - len, top, r - 6f, top, cornerPaint)
      canvas.drawLine(r, top + 6f, r, top + len, cornerPaint)
      // Bottom-left
      canvas.drawLine(left, b - len, left, b - 6f, cornerPaint)
      canvas.drawLine(left + 6f, b, left + len, b, cornerPaint)
      // Bottom-right
      canvas.drawLine(r - len, b, r - 6f, b, cornerPaint)
      canvas.drawLine(r, b - len, r, b - 6f, cornerPaint)

      // Center red laser guide
      val midY = boxRect.centerY()
      canvas.drawLine(left + 28f, midY, r - 28f, midY, laserPaint)
    }
  }
}
