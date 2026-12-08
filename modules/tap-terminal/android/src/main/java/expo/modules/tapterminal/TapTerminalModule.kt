package expo.modules.tapterminal

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.cardemulation.CardEmulation
import android.util.Log
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * HP merchant jadi "mesin tap": selama tagihan ditawarkan, HP ini menjawab seperti stiker NFC
 * berisi link Solana Pay tagihan itu (Host Card Emulation, lihat TapTerminalService). HP pembeli
 * cukup ditempelkan ke HP merchant, tanpa stiker.
 */
class TapTerminalModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TapTerminal")

    /** HP lain sudah menerima seluruh tagihan yang ditawarkan (sekali per sentuhan). */
    Events("onRead")

    OnCreate {
      // Modul dibuat saat JS berjalan, yaitu saat app terbuka; selanjutnya diikuti lewat lifecycle.
      TapTerminal.inForeground = true
      TapTerminal.onRead = {
        // Saat app sedang ditutup sendEvent bisa melempar error; jangan sampai menjatuhkan service NFC.
        runCatching { sendEvent("onRead") }.onFailure { Log.w(TAG, "onRead not delivered: ${it.message}") }
      }
    }

    OnDestroy {
      TapTerminal.tag = null
      TapTerminal.onRead = null
    }

    /** HP ini bisa menjawab sebagai tag NFC (punya NFC dengan Host Card Emulation). */
    Function("isSupported") {
      val context = context() ?: return@Function false
      NfcAdapter.getDefaultAdapter(context) != null &&
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION)
    }

    /** NFC sedang menyala. */
    Function("isEnabled") {
      val context = context() ?: return@Function false
      NfcAdapter.getDefaultAdapter(context)?.isEnabled == true
    }

    /** Mulai menawarkan `uri` (link Solana Pay) ke HP yang ditempelkan; menggantikan tagihan sebelumnya. */
    AsyncFunction("start") { uri: String ->
      val message = NdefMessage(NdefRecord.createUri(uri)).toByteArray()
      TapTerminal.tag = Type4Tag(message)
      if (TapTerminal.inForeground) preferThisService(true)
    }.runOnQueue(Queues.MAIN)

    /** Berhenti menawarkan tagihan: HP ini tidak lagi menjawab sebagai tag. */
    AsyncFunction("stop") {
      TapTerminal.tag = null
      preferThisService(false)
    }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground {
      TapTerminal.inForeground = true
      if (TapTerminal.tag != null) preferThisService(true)
    }

    OnActivityEntersBackground {
      TapTerminal.inForeground = false
      preferThisService(false)
    }
  }

  private fun context(): Context? = appContext.reactContext

  /**
   * Selama Tapdrop di depan dan menawarkan tagihan, service ini didahulukan untuk aplikasi NDEF,
   * jadi Android tidak menanyakan app mana yang dipakai kalau ada app lain yang juga mendaftarkannya.
   * Android mengharuskan ini dipasang saat activity di depan dan dilepas saat activity pergi.
   */
  private fun preferThisService(prefer: Boolean) {
    val activity = appContext.currentActivity ?: return
    val adapter = NfcAdapter.getDefaultAdapter(activity) ?: return
    try {
      val emulation = CardEmulation.getInstance(adapter)
      if (prefer) {
        emulation.setPreferredService(activity, ComponentName(activity, TapTerminalService::class.java))
      } else {
        emulation.unsetPreferredService(activity)
      }
    } catch (e: Exception) {
      // HP tanpa HCE, NFC mati, atau activity sudah tidak di depan: abaikan.
      Log.w(TAG, "preferred service ($prefer) failed: ${e.message}")
    }
  }

  private companion object {
    const val TAG = "TapTerminal"
  }
}
