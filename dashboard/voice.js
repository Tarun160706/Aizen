// Only explicitly local English voices may receive handover text.
export function narration(host, update) {
  const synth = host.speechSynthesis;
  let current, state = 'idle';
  function voice() {
    try { return synth?.getVoices().find(v => v.localService && /^en(?:-|_|$)/i.test(v.lang)); }
    catch { return undefined; }
  }
  function refresh() {
    update(current || (host.SpeechSynthesisUtterance && voice()) ? state : 'unavailable');
  }
  synth?.addEventListener?.('voiceschanged', refresh);
  function stop() {
    if (current) {
      current = null;
      synth.cancel();
    }
    state = 'idle';
  }
  function control(action, text) {
    try {
      if (action === 'stop') stop();
      const local = action === 'play' && !current && voice();
      if (local && host.SpeechSynthesisUtterance) {
        const message = new host.SpeechSynthesisUtterance(text);
        message.voice = local;
        message.lang = message.voice.lang;
        current = message;
        state = 'playing';
        message.onend = message.onerror = event => {
          if (current !== message) return;
          current = null;
          state = event.type === 'error' ? 'failed' : 'idle';
          refresh();
        };
        synth.speak(message);
      } else if (action === 'pause' && state === 'playing') {
        synth.pause();
        state = 'paused';
      } else if (action === 'resume' && state === 'paused') {
        synth.resume();
        state = 'playing';
      }
    } catch {
      stop();
      state = 'failed';
    }
    refresh();
  }
  return {control, refresh};
}
