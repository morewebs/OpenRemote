package space.moreweb.openremote

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

private const val NIGHTLY_PACKAGE = "space.moreweb.openremote.nightly"
private const val DOWNLOADS = "https://github.com/morewebs/OpenRemote/releases/download"
private const val APK_NAME = "OpenRemote-Nightly-universal.apk"
private const val MAX_APK_SIZE = 256L * 1024 * 1024

internal data class NightlyApk(val version: String, val stamp: String, val versionCode: Long) {
  // A dated asset cannot change underneath the version the person accepted.
  val url: String get() = "$DOWNLOADS/nightly-$stamp/$APK_NAME"

  companion object {
    private val pattern = Regex("""(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-nightly\.(\d{12})""")
    private val format = DateTimeFormatter.ofPattern("uuuuMMddHHmm").withResolverStyle(ResolverStyle.STRICT)

    fun parse(version: String): NightlyApk {
      val stamp = pattern.matchEntire(version)?.groupValues?.get(1)
        ?: error("Not an OpenRemote nightly version")
      // Match Gradle's versionCode, which is what Android compares on install.
      val code = LocalDateTime.parse(stamp, format).toEpochSecond(ZoneOffset.UTC) / 60
      require(code in 1..2_100_000_000L) { "Invalid nightly version code" }
      return NightlyApk(version, stamp, code)
    }
  }
}

class NightlyApkProvider : FileProvider()

@TauriPlugin
class NightlyUpdatePlugin(private val activity: Activity) : Plugin(activity) {
  private val installing = AtomicBoolean()
  private val packages get() = activity.packageManager

  @Suppress("DEPRECATION")
  private fun installed(): PackageInfo {
    check(activity.packageName == NIGHTLY_PACKAGE) { "This updater is only for OpenRemote Nightly" }
    return packages.getPackageInfo(activity.packageName, signingFlags())
  }

  @Suppress("DEPRECATION")
  private fun signingFlags() = if (Build.VERSION.SDK_INT >= 28) {
    PackageManager.GET_SIGNING_CERTIFICATES
  } else {
    PackageManager.GET_SIGNATURES
  }

  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<Signature> = if (Build.VERSION.SDK_INT >= 28) {
    info.signingInfo?.apkContentsSigners.orEmpty().toSet()
  } else {
    info.signatures.orEmpty().toSet()
  }

  @Command
  fun check(invoke: Invoke) {
    Thread {
      try {
        val current = PackageInfoCompat.getLongVersionCode(installed())
        val version = download("$DOWNLOADS/nightly/latest.json") { input ->
          JSONObject(input.reader(Charsets.UTF_8).readText()).getString("version")
        }
        val latest = NightlyApk.parse(version)
        invoke.resolve(JSObject().apply { if (latest.versionCode > current) put("version", latest.version) })
      } catch (e: Exception) {
        invoke.reject(e.message ?: "Could not check for a nightly update")
      }
    }.start()
  }

  @Command
  fun install(invoke: Invoke) {
    if (!installing.compareAndSet(false, true)) return invoke.reject("An update is already downloading")
    Thread {
      try {
        val current = installed()
        val offer = NightlyApk.parse(invoke.getArgs().getString("version"))
        require(offer.versionCode > PackageInfoCompat.getLongVersionCode(current)) { "This nightly is not newer" }
        val permissionRequired = !packages.canRequestPackageInstalls()
        val intent = if (permissionRequired) {
          Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
        } else {
          val file = fetchApk(offer, current)
          val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.nightlyupdates", file)
          Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.runOnUiThread {
          try {
            activity.startActivity(intent)
            invoke.resolve(JSObject().apply { put("permissionRequired", permissionRequired) })
          } catch (e: Exception) {
            invoke.reject(e.message ?: "Could not open Android's installer")
          } finally {
            installing.set(false)
          }
        }
      } catch (e: Exception) {
        installing.set(false)
        invoke.reject(e.message ?: "Could not download the nightly update")
      }
    }.start()
  }

  @Suppress("DEPRECATION")
  private fun fetchApk(offer: NightlyApk, installed: PackageInfo): File {
    val dir = File(activity.cacheDir, "nightly-update")
    check(dir.isDirectory || dir.mkdirs()) { "Could not prepare the update download" }
    val apk = File.createTempFile("nightly-", ".apk", dir)
    try {
      download(offer.url) { input ->
        apk.outputStream().use { output ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            require(total <= MAX_APK_SIZE) { "The update download is too large" }
            output.write(buffer, 0, count)
          }
        }
      }
      val archive = packages.getPackageArchiveInfo(apk.path, signingFlags())
        ?: error("The downloaded file is not a signed APK")
      val trusted = signers(installed)
      require(archive.packageName == NIGHTLY_PACKAGE && archive.versionName == offer.version &&
        PackageInfoCompat.getLongVersionCode(archive) == offer.versionCode &&
        trusted.isNotEmpty() && signers(archive) == trusted) {
        "The download does not match the signed OpenRemote Nightly update"
      }
      // Keep only the APK being offered to Android. The system still verifies
      // the APK and requires the person's confirmation before replacing the app.
      dir.listFiles()?.filter { it != apk }?.forEach { it.delete() }
      return apk
    } catch (e: Exception) {
      apk.delete()
      throw e
    }
  }

  private fun <T> download(url: String, read: (java.io.InputStream) -> T): T {
    val connection = URL(url).openConnection() as HttpsURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 15_000
    connection.useCaches = false
    try {
      check(connection.responseCode == 200) { "GitHub returned HTTP ${connection.responseCode}" }
      return connection.inputStream.use(read)
    } finally {
      connection.disconnect()
    }
  }
}
