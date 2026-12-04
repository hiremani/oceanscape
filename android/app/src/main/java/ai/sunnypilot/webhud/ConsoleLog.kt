package ai.sunnypilot.webhud

import android.util.Log
import android.webkit.ConsoleMessage

/** The page's console in logcat, with API keys taken out: a library logs a URL that failed with the viewer's key in
 *  it (Real world 3D's Google key, `key=` in the query), and logcat ends up in bug reports. */
object ConsoleLog {
    private val KEY = Regex("""([?&](?:key|apiKey|api_key|token)=)[^&#\s"'`]+""", RegexOption.IGNORE_CASE)

    fun redact(text: String): String = KEY.replace(text) { it.groupValues[1] + "…" }

    fun log(m: ConsoleMessage) {
        val level = when (m.messageLevel()) {
            ConsoleMessage.MessageLevel.ERROR -> Log.ERROR
            ConsoleMessage.MessageLevel.WARNING -> Log.WARN
            ConsoleMessage.MessageLevel.DEBUG, ConsoleMessage.MessageLevel.TIP -> Log.DEBUG
            else -> Log.INFO
        }
        Log.println(level, "chromium", redact("${m.message()} (${m.sourceId()}:${m.lineNumber()})"))
    }
}
