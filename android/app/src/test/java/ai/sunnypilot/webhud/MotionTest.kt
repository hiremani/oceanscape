package ai.sunnypilot.webhud

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** [Motion]: disruptive jobs and app updates only with the car known to be stopped (fails closed). */
class MotionTest {
    private fun refused(page: Double?, can: Double?, comma: Boolean?) = Motion.refusal(page, can, comma)

    @Test
    fun aSourceThatKnowsTheCarIsStoppedIsNeeded() {
        assertNull(refused(null, 0.0, null))      // the car's bus says stopped
        assertNull(refused(null, null, true))     // the comma's live carState says stopped
        assertNull(refused(0.0, 0.2, true))
        // nothing the app reads itself says stopped: the page's 0 (or nothing) proves nothing
        assertEquals("can't tell the car is stopped (no speed from the car's bus or the comma)", refused(null, null, null))
        assertNotNull(refused(0.0, null, null))
    }

    @Test
    fun anySourceSayingMovingRefuses() {
        assertEquals("not while the car is moving", refused(5.0, 0.0, true))   // the page
        assertNotNull(refused(0.0, 8.0, true))                                 // the bus
        assertNotNull(refused(0.0, 0.0, false))                                // the comma
        assertEquals("not while the car is moving: x", Motion.refusal(null, 3.0, null, ": x"))
    }

    @Test
    fun theEspSpeedFrame() {
        // ESP_VehSpdVld = 1 (byte 2 bits 1-0), ESP_VehSpd = 360 x 0.1 km/h (bytes 5-6) = 10 m/s
        assertEquals(10.0, Motion.espSpeed("0000010000016800")!!, 1e-9)
        assertEquals(0.0, Motion.espSpeed("0000010000000000")!!, 1e-9)
        assertNull(Motion.espSpeed("0000020000016800"))   // Invalid
        assertNull(Motion.espSpeed("0000000000016800"))   // Initializing
        assertNull(Motion.espSpeed("00000100"))           // short
        assertNull(Motion.espSpeed("zz00010000016800"))
    }

    @Test
    fun theCommasWord() {
        assertEquals(true, Motion.commaStopped("""{"moving":false,"stopped":true}"""))
        assertEquals(false, Motion.commaStopped("""{"moving":true,"stopped":false}"""))
        assertNull(Motion.commaStopped("""{"moving":false,"stopped":false}"""))   // carState not live
        assertNull(Motion.commaStopped("""{"moving":false}"""))                   // an older bridge
        assertNull(Motion.commaStopped("not json"))
        assertNull(Motion.commaStopped(null))
    }

    @Test
    fun thePagesSpeedOnlyWhenItIsANumber() {
        assertEquals(3.5, Motion.pageSpeed(JSONObject("""{"speed":3.5}"""))!!, 1e-9)
        assertNull(Motion.pageSpeed(JSONObject("{}")))
        assertNull(Motion.pageSpeed(JSONObject("""{"speed":null}""")))
        assertNull(Motion.pageSpeed(JSONObject("""{"speed":"0"}""")))
    }
}
