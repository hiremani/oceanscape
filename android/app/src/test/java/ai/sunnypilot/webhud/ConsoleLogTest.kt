package ai.sunnypilot.webhud

import org.junit.Assert.assertEquals
import org.junit.Test

/** [ConsoleLog.redact]: a key in a logged URL never reaches logcat; the rest of the line stays. */
class ConsoleLogTest {
    @Test
    fun keysAreTakenOut() {
        assertEquals(
            "Failed to load tileset \"https://tile.googleapis.com/v1/3dtiles/root.json?key=…\" with status 403",
            ConsoleLog.redact("Failed to load tileset \"https://tile.googleapis.com/v1/3dtiles/root.json?key=AIzaSyFAKE-123_x\" with status 403"))
        assertEquals("https://x/y.glb?session=abc&key=…&b=1", ConsoleLog.redact("https://x/y.glb?session=abc&key=SECRET&b=1"))
        assertEquals("a?apiKey=… b?TOKEN=…", ConsoleLog.redact("a?apiKey=k1 b?TOKEN=k2"))
    }

    @Test
    fun otherTextStays() {
        for (t in listOf("monkey=1", "key=value without a URL", "https://x/y?keys=1", "TilesRenderer: ok"))
            assertEquals(t, ConsoleLog.redact(t))
    }
}
