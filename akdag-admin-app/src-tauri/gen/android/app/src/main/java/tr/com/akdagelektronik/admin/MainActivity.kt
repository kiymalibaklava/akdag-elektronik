package tr.com.akdagelektronik.admin

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var activeWebView: WebView? = null
  private var safeTopDp: Int = 0
  private var safeBottomDp: Int = 0
  private lateinit var backCallback: OnBackPressedCallback

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
      != PackageManager.PERMISSION_GRANTED
    ) {
      ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CAMERA), 1001)
    }

    backCallback = object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = activeWebView
        if (wv == null) {
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
          isEnabled = true
          return
        }
        wv.evaluateJavascript(
          "(function(){try{return window.__akdagHandleBack?String(window.__akdagHandleBack()):'false';}catch(e){return 'false';}})()"
        ) { result ->
          val handled = result != null && (result == "true" || result == "\"true\"")
          if (!handled) {
            runOnUiThread {
              backCallback.isEnabled = false
              onBackPressedDispatcher.onBackPressed()
              backCallback.isEnabled = true
            }
          }
        }
      }
    }
    onBackPressedDispatcher.addCallback(this, backCallback)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    activeWebView = webView
    webView.addJavascriptInterface(NativeScannerBridge(), "AkdagNative")

    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val density = resources.displayMetrics.density.coerceAtLeast(1f)
      safeTopDp = (bars.top / density).toInt()
      safeBottomDp = (bars.bottom / density).toInt()
      pushSafeAreaCssVars(view as? WebView ?: webView)
      insets
    }
    ViewCompat.requestApplyInsets(webView)
  }

  private fun pushSafeAreaCssVars(webView: WebView) {
    val js = "try{document.documentElement.style.setProperty('--sat','${safeTopDp}px');document.documentElement.style.setProperty('--sab','${safeBottomDp}px');}catch(e){}"
    webView.post { webView.evaluateJavascript(js, null) }
  }

  inner class NativeScannerBridge {
    @JavascriptInterface
    fun isNativeScannerAvailable(): Boolean = true

    @JavascriptInterface
    fun getSafeAreaInsets(): String = "${safeTopDp},${safeBottomDp}"

    @JavascriptInterface
    fun openExternalUrl(url: String?) {
      val clean = url?.trim().orEmpty()
      if (clean.isEmpty()) return
      val isAllowed = clean.startsWith("tel:", ignoreCase = true) ||
        clean.startsWith("https://wa.me/", ignoreCase = true) ||
        clean.startsWith("whatsapp:", ignoreCase = true)
      if (!isAllowed) return

      runOnUiThread {
        try {
          val uri = Uri.parse(clean)
          val intent = if (clean.startsWith("tel:", ignoreCase = true)) {
            Intent(Intent.ACTION_DIAL, uri)
          } else {
            Intent(Intent.ACTION_VIEW, uri)
          }
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          startActivity(intent)
        } catch (_: Exception) {
        }
      }
    }

    @JavascriptInterface
    fun openBarcodeScanner(title: String?) {
      runOnUiThread {
        val intent = Intent(this@MainActivity, BarcodeScannerActivity::class.java).apply {
          putExtra(BarcodeScannerActivity.EXTRA_TITLE, title ?: "Barkod Okut")
        }
        launchActivityForResult(intent) { result ->
          val data = result?.data
          val js = if (result?.resultCode == Activity.RESULT_OK && data != null) {
            if (data.getBooleanExtra(BarcodeScannerActivity.EXTRA_MANUAL, false)) {
              "window.__akdagNativeScanResult && window.__akdagNativeScanResult({ mode: 'manual' })"
            } else {
              val code = data.getStringExtra(BarcodeScannerActivity.EXTRA_BARCODE).orEmpty().trim()
              if (code.isNotEmpty()) {
                "window.__akdagNativeScanResult && window.__akdagNativeScanResult({ mode: 'scanned', code: ${JSONObject.quote(code)} })"
              } else {
                "window.__akdagNativeScanResult && window.__akdagNativeScanResult({ mode: 'cancelled' })"
              }
            }
          } else {
            "window.__akdagNativeScanResult && window.__akdagNativeScanResult({ mode: 'cancelled' })"
          }

          activeWebView?.post {
            activeWebView?.evaluateJavascript(js, null)
          }
        }
      }
    }
  }
}
