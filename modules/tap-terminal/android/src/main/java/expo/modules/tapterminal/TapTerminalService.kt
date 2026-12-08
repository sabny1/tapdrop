package expo.modules.tapterminal

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * Dipanggil sistem NFC saat HP lain (pembaca) memilih aplikasi NDEF di HP ini. Menjawab sebagai
 * tag Type 4 berisi tagihan yang sedang ditawarkan (TapTerminal.tag), atau "tidak ada" (6A82)
 * kalau tidak ada tagihan atau Tapdrop sedang tidak terbuka di depan: pembaca lalu menganggap HP
 * ini bukan tag NDEF. Semua callback HostApduService berjalan di thread utama.
 */
class TapTerminalService : HostApduService() {
  override fun processCommandApdu(commandApdu: ByteArray?, extras: Bundle?): ByteArray {
    val apdu = commandApdu ?: return Type4Tag.SW_WRONG_LENGTH
    val tag = TapTerminal.servingTag() ?: return Type4Tag.SW_FILE_NOT_FOUND
    return tag.process(apdu) { TapTerminal.reportRead() }
  }

  override fun onDeactivated(reason: Int) {
    // Pembaca menjauh (DEACTIVATION_LINK_LOSS) atau memilih aplikasi lain (DEACTIVATION_DESELECTED).
    TapTerminal.tag?.reset()
  }
}

/** Status bersama modul (JS) dan service (sistem NFC). Ditulis dan dibaca di thread utama. */
internal object TapTerminal {
  /** Tagihan yang sedang ditawarkan; null = HP ini tidak menjawab sebagai tag. */
  @Volatile var tag: Type4Tag? = null

  /** Activity Tapdrop sedang di depan (resumed). Di luar itu HP tidak menjawab. */
  @Volatile var inForeground = false

  /** Dipanggil saat pembaca selesai menerima seluruh tagihan. */
  @Volatile var onRead: (() -> Unit)? = null

  fun servingTag(): Type4Tag? = if (inForeground) tag else null

  fun reportRead() {
    onRead?.invoke()
  }
}
