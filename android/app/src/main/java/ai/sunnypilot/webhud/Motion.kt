package ai.sunnypilot.webhud

import org.json.JSONObject

/**
 * Whether the car is stopped, for what would be dangerous while it moves: the comma's disruptive jobs (stopping
 * openpilot, a reboot, a panda flash, [CommaManager]) and the app updating itself, which restarts the HUD ([AppUpdater]).
 *
 * Fails closed: something the app reads itself must say the car is stopped, and nothing may say it is moving.
 * - The car's own bus: ESP_VehSpd in ESP_0x318 on IBUS1 ([CanBridge]), while that bus is awake and the speed valid.
 * - The comma: /api/status `stopped`, true only while its carState is live (an older bridge without it is unknown).
 * - The page's speed only ever refuses: a missing or stale reading there proves nothing.
 */
object Motion {
    const val MOVING_MS = 1.0
    private const val ESP_BUS = "IBUS1"
    private const val ESP_ADDR = 0x318

    /** Why the job can't run now, or null when it may. Any source saying moving refuses; so does no source saying stopped. */
    fun refusal(pageSpeed: Double?, canSpeed: Double?, comma: Boolean?, doing: String = ""): String? {
        val moving = (pageSpeed != null && pageSpeed > MOVING_MS) || (canSpeed != null && canSpeed > MOVING_MS) || comma == false
        if (moving) return "not while the car is moving$doing"
        if (canSpeed == null && comma != true) return "can't tell the car is stopped (no speed from the car's bus or the comma)$doing"
        return null
    }

    /** The car's speed (m/s) from its own bus, or null when it isn't known: the bus asleep, no frame, or not valid. */
    fun canSpeed(): Double? {
        if (!CanBridge.awake(ESP_BUS)) return null
        return espSpeed(CanBridge.frame(ESP_BUS, ESP_ADDR) ?: return null)
    }

    /** ESP_0x318 (hex payload): ESP_VehSpd (16 bits from byte 5, big-endian, 0.1 km/h) when ESP_VehSpdVld (byte 2,
     *  bits 1-0) is Valid, in m/s; else null. ibus_tables.js has the same layout. */
    fun espSpeed(hex: String): Double? {
        if (hex.length < 14 || hex.length % 2 != 0) return null
        val b = try { ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() } } catch (e: NumberFormatException) { return null }
        if ((b[2].toInt() and 0x03) != 1) return null
        val raw = ((b[5].toInt() and 0xFF) shl 8) or (b[6].toInt() and 0xFF)
        return raw * 0.1 / 3.6
    }

    /** The comma's word: true when its /api/status says `stopped`, false when it says `moving`, null when it can't say. */
    fun commaStopped(statusJson: String?): Boolean? {
        val st = statusJson?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return null
        if (st.optBoolean("moving", false)) return false
        return if (st.has("stopped") && st.optBoolean("stopped", false)) true else null
    }

    /** Asks the comma (a short timeout): see [commaStopped]. */
    fun askComma(d: Device?): Boolean? {
        d ?: return null
        val st = Probe.request(d.host, d.port, "GET", "/api/status", timeoutMs = 3000) ?: return null
        return if (st.first == 200) commaStopped(st.second) else null
    }

    /** The page's speed from a request body: null when it isn't there or isn't a number. */
    fun pageSpeed(req: JSONObject): Double? = req.opt("speed").let { if (it is Number) it.toDouble().takeIf { v -> v.isFinite() } else null }
}
