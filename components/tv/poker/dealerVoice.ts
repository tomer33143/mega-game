/**
 * The dealer speaks Hebrew lines through the browser's speech synthesis
 * (he-IL voice if the TV has one; otherwise only the subtitle shows).
 * A female dealer gets a higher pitch than a male one.
 */
let heVoice: SpeechSynthesisVoice | null | undefined;

function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  if (heVoice !== undefined && heVoice !== null) return heVoice;
  const voices = window.speechSynthesis.getVoices();
  heVoice = voices.find((v) => v.lang?.toLowerCase().startsWith('he')) ?? null;
  return heVoice;
}

export function speakDealer(text: string, gender: 'male' | 'female', muted = false): void {
  if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const voice = pickVoice();
  if (!voice) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1.05;
    u.pitch = gender === 'female' ? 1.35 : 0.75;
    u.volume = 0.9;
    window.speechSynthesis.speak(u);
  } catch {
    // Speech is decoration only.
  }
}
