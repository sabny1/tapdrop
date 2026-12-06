package expo.modules.walletdetect

import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Deteksi wallet Solana (Mobile Wallet Adapter) yang terpasang, tanpa membuka app apa pun.
 *
 * Library MWA hanya bisa menarget wallet lewat URI (`transact(cb, { baseUri })`), dan Android
 * membuka URI https di browser kalau tidak ada app terverifikasi untuk domainnya. Jadi sebelum
 * menampilkan tombol "Continue with Seeker", app menanyakan dulu ke Android ke mana App Link
 * Solana Mobile akan diarahkan, dengan cara yang sama seperti SDK Seeker Connect resmi
 * (MwaSeekerLink.walletFor): resolveActivity, lalu pastikan hasilnya wallet MWA.
 */
class WalletDetectModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WalletDetect")

    /** Semua wallet MWA yang terpasang: { packageName, label }. */
    Function("getMwaWallets") {
      mwaWallets().map { it.toMap() }
    }

    /**
     * Wallet MWA yang akan dibuka Android untuk `<baseUri>/v1/associate/local`, atau null kalau
     * URI itu jatuh ke browser, ke dialog pilihan, atau ke app yang bukan wallet MWA.
     */
    Function("resolveWalletLink") { baseUri: String ->
      val pm = packageManager() ?: return@Function null
      val uri = Uri.parse(baseUri.trimEnd('/') + "/v1/associate/local")
      if (uri.scheme != "https" || uri.host.isNullOrEmpty()) return@Function null
      val intent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
      val handler = resolve(pm, intent)?.activityInfo?.packageName ?: return@Function null
      mwaWallets().firstOrNull { it.packageName == handler }?.toMap()
    }
  }

  private data class Wallet(val packageName: String, val label: String) {
    fun toMap() = mapOf("packageName" to packageName, "label" to label)
  }

  private fun packageManager(): PackageManager? = appContext.reactContext?.packageManager

  private fun mwaWallets(): List<Wallet> {
    val pm = packageManager() ?: return emptyList()
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("solana-wallet:/v1/associate/local"))
      .addCategory(Intent.CATEGORY_BROWSABLE)
    return query(pm, intent)
      .mapNotNull { info ->
        val activity = info.activityInfo ?: return@mapNotNull null
        // Nama aplikasinya (mis. "Phantom"), bukan nama activity MWA-nya.
        Wallet(activity.packageName, activity.applicationInfo.loadLabel(pm).toString())
      }
      .distinctBy { it.packageName }
  }

  @Suppress("DEPRECATION")
  private fun query(pm: PackageManager, intent: Intent): List<ResolveInfo> =
    if (Build.VERSION.SDK_INT >= 33) {
      pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
    } else {
      pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
    }

  @Suppress("DEPRECATION")
  private fun resolve(pm: PackageManager, intent: Intent): ResolveInfo? =
    if (Build.VERSION.SDK_INT >= 33) {
      pm.resolveActivity(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
    } else {
      pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
    }
}
