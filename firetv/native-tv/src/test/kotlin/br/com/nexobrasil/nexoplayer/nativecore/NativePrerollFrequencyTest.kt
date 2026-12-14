package br.com.nexobrasil.nexoplayer.nativecore
import org.junit.Assert.*
import org.junit.Test
class NativePrerollFrequencyTest {
    @Test fun audioAndVideoShareFirstAdAndCooldown(){
        val f=NativePrerollFrequency()
        assertTrue(f.eligible("preroll_audio","a",1000))
        f.enter("preroll_audio","a");f.played("preroll_audio",1000);f.home()
        assertFalse(f.eligible("preroll_video","v",2000))
        f.enter("preroll_video","v")
        assertFalse(f.eligible("preroll_video","v2",900999))
        assertTrue(f.eligible("preroll_video","v2",901000))
        f.enter("preroll_video","v2");f.played("preroll_video",901000)
        assertFalse(f.eligible("preroll_audio","a",901001))
    }
    @Test fun videoAlsoSpendsAudioBudget(){
        val f=NativePrerollFrequency()
        assertTrue(f.eligible("preroll_video","v",1000))
        f.enter("preroll_video","v");f.played("preroll_video",1000)
        assertFalse(f.eligible("preroll_audio","a",2000))
        assertTrue(f.eligible("preroll_audio","a",901000))
    }
    @Test fun failedAdDoesNotSpendBudget(){
        val f=NativePrerollFrequency()
        f.enter("preroll_video","v");f.home()
        assertTrue(f.eligible("preroll_video","v",3000))
        assertTrue(f.eligible("preroll_audio","a",3000))
    }
    @Test fun homeReturnDoesNotRepeatAlreadyPlayedAd(){
        val f=NativePrerollFrequency()
        f.enter("preroll_audio","a");f.played("preroll_audio",1000);f.home()
        assertFalse(f.eligible("preroll_audio","a",999999))
        assertFalse(f.eligible("preroll_video","v",999999))
    }
    @Test fun sameChannelDoesNotRepeatAfterCooldown(){
        val f=NativePrerollFrequency()
        f.enter("preroll_video","v");f.played("preroll_video",1000)
        assertFalse(f.eligible("preroll_video","v",901000))
    }
}
