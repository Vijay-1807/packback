function toWav(samples, sampleRate) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const header = new DataView(bytes);
  const writeText = (start, text) => [...text].forEach((letter, index) => {
    header.setUint8(start + index, letter.charCodeAt(0));
  });
  writeText(0, "RIFF");
  header.setUint32(4, bytes.byteLength - 8, true);
  writeText(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  writeText(36, "data");
  header.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    header.setInt16(44 + index * 2, Math.max(-32768, Math.min(32767, sample * 32768)), true);
  });
  return bytes;
}

export async function startLocalRecording(onResult, onError, onEnd) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, autoGainControl: false, noiseSuppression: false, echoCancellation: false },
  });
  let recorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (error) {
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
  const chunks = [];
  let cancelled = false;
  const stop = () => { if (recorder.state === "recording") recorder.stop(); };
  const timer = setTimeout(stop, 11500);
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  recorder.onerror = () => { onError("Microphone recording stopped. Try again."); };
  recorder.onstop = async () => {
    clearTimeout(timer);
    stream.getTracks().forEach(track => track.stop());
    let context;
    try {
      if (cancelled) return;
      if (!chunks.length) {
        onError("No speech was captured. Tap to try again.");
        return;
      }
      const recording = new Blob(chunks, { type: recorder.mimeType });
      context = new AudioContext({ sampleRate: 16000 });
      const audio = await context.decodeAudioData(await recording.arrayBuffer());
      const wav = toWav(audio.getChannelData(0), audio.sampleRate);
      const response = await fetch("/local-speech", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav });
      if (!response.ok) throw new Error("Windows speech recognition failed");
      const { transcript } = await response.json();
      if (!cancelled && transcript) onResult(transcript);
    } catch {
      if (!cancelled) onError("Windows speech could not read this recording. Try again or switch to Chrome recognition.");
    } finally {
      if (context) void context.close();
      onEnd();
    }
  };
  try {
    recorder.start();
  } catch (error) {
    clearTimeout(timer);
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
  return { stop, abort: () => { cancelled = true; stop(); } };
}
