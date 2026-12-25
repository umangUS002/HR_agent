import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

interface VoiceButtonProps {
  onRecordingComplete: (audioBlob: Blob) => void;
  disabled: boolean;
  onError: (msg: string) => void;
}

export function VoiceButton({ onRecordingComplete, disabled, onError }: VoiceButtonProps) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
    setSeconds(0);
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('Your browser does not support microphone recording (use Chrome/Edge on localhost).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeOptions = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = mimeOptions.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blobType = chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: blobType });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (blob.size > 0) {
          onRecordingComplete(blob);
        }
      };

      recorderRef.current = recorder;
      recorder.start(200);
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Microphone permission denied.');
    }
  };

  const handleClick = () => {
    if (disabled) return;
    if (recording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const fmt = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled && !recording}
      title={
        recording
          ? 'Stop recording & run voice guardrails'
          : 'Ask by speaking (Whisper STT + edge-tts)'
      }
      className={`voxel-btn flex items-center justify-center gap-1.5 h-10 sm:h-11 px-2.5 sm:px-3.5 font-pixel text-[11px] font-bold shrink-0 ${
        recording
          ? 'bg-[#d93838] text-[#fffaf0] pixel-pulse'
          : 'bg-[#2ea9c9] text-[#fffaf0]'
      }`}
    >
      {recording ? (
        <>
          <Square className="w-3.5 h-3.5 fill-[#ffe27a] text-[#ffe27a]" />
          <span>{fmt}</span>
        </>
      ) : (
        <>
          <Mic className="w-4 h-4 text-[#fffaf0]" />
          <span className="hidden sm:inline">SPEAK</span>
        </>
      )}
    </button>
  );
}
