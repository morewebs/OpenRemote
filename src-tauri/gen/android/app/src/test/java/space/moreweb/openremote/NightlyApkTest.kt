package space.moreweb.openremote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class NightlyApkTest {
  @Test
  fun usesTheDatedUniversalAssetAndThePublishedVersionCode() {
    val apk = NightlyApk.parse("0.6.8-nightly.202611301320")
    assertEquals(Instant.parse("2026-11-30T13:20:00Z").epochSecond / 60, apk.versionCode)
    assertEquals(
      "https://github.com/morewebs/OpenRemote/releases/download/nightly-202611301320/OpenRemote-Nightly-universal.apk",
      apk.url,
    )
    val after = NightlyApk.parse("0.6.8-nightly.202611301321")
    assertEquals(apk.versionCode + 1, after.versionCode)
  }

  @Test
  fun rejectsOtherChannelsInvalidDatesAndUrlFragments() {
    for (version in listOf(
      "0.6.8",
      "0.6.8-beta.202611301320",
      "0.6.8-nightly.202602301320",
      "0.6.8-nightly.202611301320/Other.apk",
    )) {
      assertTrue(version, runCatching { NightlyApk.parse(version) }.isFailure)
    }
  }
}
