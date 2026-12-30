import { useState } from "react";
import { Volume2 } from "lucide-react";
import { playSound, readScoreSound, saveScoreSound, SCORE_SOUND_NAME, type ScoreSound, type SoundPlace } from "@/lib/scoreSound";
import "./score-sound.css";

export default function ScoreSoundSettings({ place }: { place: SoundPlace }) {
  const [value, setValue] = useState<ScoreSound>(() => readScoreSound(place)), [error, setError] = useState("");
  const change = (next: ScoreSound) => { setValue(next); saveScoreSound(place, next); };
  return <section className="score-sound" aria-label="Som da pontuação">
    <h3>Som da pontuação</h3>
    <div className="score-sound-line"><div><strong>Tocar som ao pontuar</strong><p>Toca neste computador. Se o áudio dele entra na mesa ou no vMix, o som vai para o ar.</p></div>
      <button type="button" role="switch" aria-checked={value.on} aria-label="Tocar som ao pontuar" className="score-sound-switch" onClick={() => change({ ...value, on: !value.on })}><i/></button></div>
    <label className="score-sound-volume"><span>Volume<b>{value.volume}%</b></span><input type="range" min={0} max={100} step={5} value={value.volume} onChange={event => change({ ...value, volume: Number(event.target.value) })}/></label>
    <div className="score-sound-line"><span className="score-sound-file">{SCORE_SOUND_NAME}</span><button type="button" className="score-sound-play" onClick={() => { setError(""); playSound(value.volume).catch(() => setError("Este computador não tocou o som. Confira a saída de áudio do Windows.")); }}><Volume2 size={15}/>Ouvir</button></div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
