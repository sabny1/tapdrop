package expo.modules.tapterminal

/**
 * Tag NFC Forum Type 4 (mapping 2.0) yang hanya bisa dibaca, berisi satu pesan NDEF. HP pembaca
 * (Android, iPhone, atau pembaca NFC lain) membacanya persis seperti stiker NFC biasa:
 *   1. SELECT aplikasi NDEF (AID D2760000850101)
 *   2. SELECT berkas Capability Container (E103), lalu READ BINARY isinya (15 byte)
 *   3. SELECT berkas NDEF (E104), READ BINARY panjang pesan (NLEN, 2 byte), lalu READ BINARY isinya
 *
 * Pilihan aplikasi dan berkas hanya berlaku selama satu sentuhan: panggil reset() saat sentuhan
 * berakhir (HostApduService.onDeactivated). Semua method dipanggil di thread utama.
 */
internal class Type4Tag(message: ByteArray) {
  /** Berkas NDEF: NLEN (2 byte, big endian) lalu pesannya. */
  private val ndefFile: ByteArray

  /** Berkas Capability Container: cara membaca tag ini. */
  private val ccFile: ByteArray

  private var appSelected = false
  private var file: ByteArray? = null
  private var readReported = false

  init {
    require(message.size in MIN_MESSAGE..MAX_MESSAGE) { "NDEF message size ${message.size} not supported" }
    ndefFile = u16(message.size) + message
    ccFile = u16(CC_LENGTH) +
      byteArrayOf(MAPPING_VERSION_2) +
      u16(MLE) + // paling banyak byte yang dikirim per READ BINARY
      u16(MLC) + // paling banyak byte per perintah tulis (tag ini tidak bisa ditulis)
      byteArrayOf(NDEF_FILE_CONTROL_TLV, 0x06) +
      NDEF_FILE_ID +
      u16(ndefFile.size) + // ukuran maksimal berkas NDEF = ukurannya sekarang
      byteArrayOf(ACCESS_GRANTED, ACCESS_DENIED) // boleh dibaca, tidak boleh ditulis
  }

  /** Sentuhan berakhir: pembaca berikutnya mulai lagi dari SELECT aplikasi. */
  fun reset() {
    appSelected = false
    file = null
    readReported = false
  }

  /**
   * Jawaban untuk satu perintah APDU dari pembaca. `onFullyRead` dipanggil sekali per sentuhan,
   * saat pembaca diberi byte terakhir pesan NDEF.
   */
  fun process(apdu: ByteArray, onFullyRead: () -> Unit): ByteArray {
    if (apdu.size < 4) return SW_WRONG_LENGTH
    if (apdu[0] != 0x00.toByte()) return SW_CLA_NOT_SUPPORTED
    val p1 = apdu[2].toInt() and 0xFF
    val p2 = apdu[3].toInt() and 0xFF
    return when (apdu[1].toInt() and 0xFF) {
      INS_SELECT -> select(apdu, p1)
      INS_READ_BINARY -> readBinary(apdu, p1, p2, onFullyRead)
      INS_UPDATE_BINARY -> SW_SECURITY_NOT_SATISFIED
      else -> SW_INS_NOT_SUPPORTED
    }
  }

  private fun select(apdu: ByteArray, p1: Int): ByteArray {
    val data = commandData(apdu) ?: return SW_WRONG_LENGTH
    return when (p1) {
      // Pilih aplikasi berdasarkan namanya (AID).
      0x04 -> {
        if (!data.contentEquals(NDEF_AID)) {
          reset()
          return SW_FILE_NOT_FOUND
        }
        appSelected = true
        file = null
        SW_OK
      }
      // Pilih berkas berdasarkan ID-nya (P2 0x0C di mapping 2.0, 0x00 di 1.0; keduanya diterima).
      0x00 -> {
        if (!appSelected) return SW_FILE_NOT_FOUND
        file = when {
          data.contentEquals(CC_FILE_ID) -> ccFile
          data.contentEquals(NDEF_FILE_ID) -> ndefFile
          else -> return SW_FILE_NOT_FOUND
        }
        SW_OK
      }
      else -> SW_WRONG_P1P2
    }
  }

  private fun readBinary(apdu: ByteArray, p1: Int, p2: Int, onFullyRead: () -> Unit): ByteArray {
    val current = file ?: return SW_NO_CURRENT_FILE
    // Bit 8 P1 = alamat berkas pendek (short EF identifier), tidak dipakai Type 4 Tag.
    if (p1 and 0x80 != 0) return SW_WRONG_P1P2
    val offset = (p1 shl 8) or p2
    val wanted = expectedLength(apdu) ?: return SW_WRONG_LENGTH
    // Jawaban tanpa data dianggap rusak oleh pembaca Android, jadi offset di ujung berkas juga ditolak.
    if (offset >= current.size) return SW_WRONG_OFFSET
    // Tidak pernah lebih dari MLE (yang diumumkan di CC), walau pembaca meminta lebih.
    val end = minOf(current.size, offset + minOf(wanted, MLE))
    if (current === ndefFile && end == current.size && !readReported) {
      readReported = true
      onFullyRead()
    }
    return current.copyOfRange(offset, end) + SW_OK
  }

  /** Data perintah (setelah byte Lc), atau null kalau panjangnya tidak cocok. */
  private fun commandData(apdu: ByteArray): ByteArray? {
    if (apdu.size < 5) return null
    val lc = apdu[4].toInt() and 0xFF
    if (lc == 0 || apdu.size < 5 + lc) return null
    return apdu.copyOfRange(5, 5 + lc)
  }

  /** Jumlah byte yang diminta READ BINARY (Le), atau null kalau bentuk perintahnya salah. */
  private fun expectedLength(apdu: ByteArray): Int? = when (apdu.size) {
    4 -> SHORT_LE_MAX
    5 -> (apdu[4].toInt() and 0xFF).let { if (it == 0) SHORT_LE_MAX else it }
    7 -> if (apdu[4] != 0x00.toByte()) {
      null
    } else {
      (((apdu[5].toInt() and 0xFF) shl 8) or (apdu[6].toInt() and 0xFF)).let { if (it == 0) EXTENDED_LE_MAX else it }
    }
    else -> null
  }

  companion object {
    /** AID aplikasi NDEF NFC Forum Type 4 Tag, mapping 2.0 (sama dengan aid-filter di manifest). */
    val NDEF_AID = byteArrayOf(0xD2.toByte(), 0x76, 0x00, 0x00, 0x85.toByte(), 0x01, 0x01)
    val CC_FILE_ID = byteArrayOf(0xE1.toByte(), 0x03)
    val NDEF_FILE_ID = byteArrayOf(0xE1.toByte(), 0x04)

    private const val CC_LENGTH = 15
    private const val MAPPING_VERSION_2: Byte = 0x20
    private const val NDEF_FILE_CONTROL_TLV: Byte = 0x04
    private const val ACCESS_GRANTED: Byte = 0x00
    private const val ACCESS_DENIED: Byte = 0xFF.toByte()

    /**
     * Paling banyak byte data per jawaban READ BINARY. Dijaga di bawah 255 supaya pembaca memakai
     * READ BINARY biasa (Le 1 byte), bukan bentuk panjang yang tidak didukung semua HP.
     */
    const val MLE = 0xF6

    /** Paling banyak byte data per perintah dari pembaca (hanya dipakai untuk menulis). */
    private const val MLC = 0xF6

    /**
     * Ukuran pesan NDEF terkecil dan terbesar. Pembaca Android menolak CC mapping 2.0 yang ukuran
     * berkas NDEF-nya (NLEN + pesan) di bawah 5 atau di atas 0x7FFF, dan pesan di bawah 3 byte.
     */
    private const val MIN_MESSAGE = 3
    const val MAX_MESSAGE = 0x7FFF - 2

    private const val SHORT_LE_MAX = 256
    private const val EXTENDED_LE_MAX = 65536

    private const val INS_SELECT = 0xA4
    private const val INS_READ_BINARY = 0xB0
    private const val INS_UPDATE_BINARY = 0xD6

    val SW_OK = byteArrayOf(0x90.toByte(), 0x00)
    val SW_WRONG_LENGTH = byteArrayOf(0x67, 0x00)
    val SW_SECURITY_NOT_SATISFIED = byteArrayOf(0x69, 0x82.toByte())
    val SW_NO_CURRENT_FILE = byteArrayOf(0x69, 0x86.toByte())
    val SW_FILE_NOT_FOUND = byteArrayOf(0x6A, 0x82.toByte())
    val SW_WRONG_P1P2 = byteArrayOf(0x6A, 0x86.toByte())
    val SW_WRONG_OFFSET = byteArrayOf(0x6B, 0x00)
    val SW_INS_NOT_SUPPORTED = byteArrayOf(0x6D, 0x00)
    val SW_CLA_NOT_SUPPORTED = byteArrayOf(0x6E, 0x00)

    private fun u16(value: Int) = byteArrayOf((value shr 8).toByte(), value.toByte())
  }
}
