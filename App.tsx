
import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import { Message, BotState } from './types';
import BrotiAvatar from './components/BrotiAvatar';
import { Mic, MicOff, Send, Volume2, VolumeX, Trash2, Sprout, Leaf, Wind, Loader2, Moon, Sun, Key, ExternalLink, AlertCircle } from 'lucide-react';

// --- Utilidades de Audio y Conversión ---
function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function encode(bytes: Uint8Array) {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

const App: React.FC = () => {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '¡Hola! Soy Broti. 🌱 Soy experto en huertos y estoy aquí para ayudarte paso a paso. ¿Qué quieres plantar hoy?',
      timestamp: Date.now(),
    }
  ]);
  const [inputText, setInputText] = useState('');
  const [botState, setBotState] = useState<BotState>(BotState.IDLE);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [interimUserText, setInterimUserText] = useState('');
  const [interimBotText, setInterimBotText] = useState('');

  const audioInCtxRef = useRef<AudioContext | null>(null);
  const audioOutCtxRef = useRef<AudioContext | null>(null);
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  
  const transcriptionInput = useRef('');
  const transcriptionOutput = useRef('');
  const isRecordingRef = useRef(false);

  useEffect(() => {
    const checkInitialKey = async () => {
      // @ts-ignore
      if (window.aistudio?.hasSelectedApiKey) {
        // @ts-ignore
        const selected = await window.aistudio.hasSelectedApiKey();
        setHasKey(selected);
      } else {
        setHasKey(true); // Entorno de desarrollo sin selector
      }
    };
    checkInitialKey();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimUserText, interimBotText]);

  const handleSelectKey = async () => {
    // @ts-ignore
    if (window.aistudio?.openSelectKey) {
      // @ts-ignore
      await window.aistudio.openSelectKey();
      setHasKey(true);
    }
  };

  const handleApiError = (err: any) => {
    console.error("Error de API:", err);
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes("permission") || msg.toLowerCase().includes("not found") || msg.includes("403")) {
      setHasKey(false);
    }
  };

  const stopAllAudio = () => {
    activeSourcesRef.current.forEach(source => {
      try { source.stop(); } catch (e) {}
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    // Do not set BotState.IDLE here, let `playAudioChunk` or `cleanup` handle it based on context
  };

  const playAudioChunk = async (base64Data: string) => {
    if (!isAudioEnabled) {
      return; // Do not play audio if disabled. Caller will manage state.
    }
    
    if (!audioOutCtxRef.current) {
      audioOutCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }
    const ctx = audioOutCtxRef.current;
    if (ctx.state === 'suspended') await ctx.resume();

    setBotState(BotState.SPEAKING); // Set Broti to speaking
    nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);

    try {
      const audioBuffer = await decodeAudioData(decode(base64Data), ctx, 24000, 1);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      
      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0) {
          setBotState(BotState.IDLE); // Set IDLE when all audio in queue is done
        }
      };

      source.start(nextStartTimeRef.current);
      nextStartTimeRef.current += audioBuffer.duration;
      activeSourcesRef.current.add(source);
    } catch (err) {
      console.error('Error al reproducir audio:', err);
      // If error occurs, ensure state is handled if no other audio is playing
      if (activeSourcesRef.current.size === 0) {
        setBotState(BotState.IDLE);
      }
    }
  };

  const cleanup = () => {
    isRecordingRef.current = false;
    setIsRecording(false);
    setInterimUserText('');
    setInterimBotText('');
    setBotState(BotState.IDLE); // Explicitly set IDLE on full cleanup
    stopAllAudio();

    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch(e) {}
      sessionRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  const handleVoiceInteraction = async () => {
    if (isRecording) {
      const finalInput = transcriptionInput.current.trim() || interimUserText.trim();
      if (finalInput) addMessage('user', finalInput);
      cleanup();
      return;
    }

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      // Initialize AudioContext without specific sampleRate to match hardware
      if (!audioInCtxRef.current) audioInCtxRef.current = new AudioContext();
      await audioInCtxRef.current.resume();

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      
      setIsRecording(true);
      isRecordingRef.current = true;
      setBotState(BotState.LISTENING);
      transcriptionInput.current = '';
      transcriptionOutput.current = '';

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            const source = audioInCtxRef.current!.createMediaStreamSource(stream);
            const processor = audioInCtxRef.current!.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            
            processor.onaudioprocess = (e) => {
              if (!isRecordingRef.current) return;
              const inputData = e.inputBuffer.getChannelData(0);
              const inputSampleRate = audioInCtxRef.current!.sampleRate;
              const targetSampleRate = 16000;

              let pcmData = inputData;

              // Resample if necessary
              if (inputSampleRate !== targetSampleRate) {
                const originalLength = inputData.length;
                const newLength = Math.round(originalLength * (targetSampleRate / inputSampleRate));
                const resampledData = new Float32Array(newLength);
                const ratio = originalLength / newLength;

                for (let i = 0; i < newLength; i++) {
                  const oldIdx = i * ratio;
                  const fract = oldIdx - Math.floor(oldIdx);
                  const prev = inputData[Math.floor(oldIdx)];
                  const next = inputData[Math.ceil(oldIdx)] || prev; // Handle end of array
                  resampledData[i] = prev + fract * (next - prev); // Simple linear interpolation
                }
                pcmData = resampledData;
              }

              const l = pcmData.length;
              const int16 = new Int16Array(l);
              for (let i = 0; i < l; i++) {
                int16[i] = Math.max(-1, Math.min(1, pcmData[i])) * 32767;
              }
              sessionPromise.then(session => {
                if (session && isRecordingRef.current) {
                  session.sendRealtimeInput({ 
                    media: { 
                      data: encode(new Uint8Array(int16.buffer)), 
                      mimeType: `audio/pcm;rate=${targetSampleRate}` // Ensure correct rate in MIME type
                    } 
                  });
                }
              });
            };
            source.connect(processor);
            processor.connect(audioInCtxRef.current!.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.inputTranscription) {
              transcriptionInput.current += message.serverContent.inputTranscription.text;
              setInterimUserText(transcriptionInput.current);
            }
            if (message.serverContent?.outputTranscription) {
              transcriptionOutput.current += message.serverContent.outputTranscription.text;
              setInterimBotText(transcriptionOutput.current);
            }
            if (message.serverContent?.turnComplete) {
              const finalBotText = transcriptionOutput.current.trim();
              if (finalBotText) {
                addMessage('assistant', finalBotText);
                transcriptionOutput.current = '';
                setInterimBotText('');
              }
            }
            const audioData = message.serverContent?.modelTurn?.parts?.find(p => p.inlineData)?.inlineData?.data;
            if (audioData) playAudioChunk(audioData);
          },
          onclose: () => cleanup(),
          onerror: (e) => handleApiError(e),
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
          systemInstruction: 'Eres Broti, experto en huertos. Da instrucciones claras y amigables paso a paso.',
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        }
      });
      sessionRef.current = await sessionPromise;
    } catch (err) {
      handleApiError(err);
      cleanup();
    }
  };

  const handleSendText = async () => {
    if (!inputText.trim() || botState === BotState.THINKING) return;
    const text = inputText;
    setInputText('');
    addMessage('user', text);
    setBotState(BotState.THINKING);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const textResponsePromise = ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: text,
        config: { systemInstruction: 'Eres Broti, experto en huertos. Responde amigable y con instrucciones de qué hacer. Máximo 3 oraciones.' }
      });
      
      const textResponse = await textResponsePromise;
      const botText = textResponse.text || '¡Vaya! Algo falló. 🌿';

      // Start TTS call with the actual botText
      const ttsResponsePromise = ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ parts: [{ text: botText }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
        },
      });

      // Start typing animation immediately
      let charIndex = 0;
      setInterimBotText(''); // Clear previous interim text
      setBotState(BotState.SPEAKING); // Set SPEAKING state for Broti avatar during typing/audio

      const typeChar = () => {
        if (charIndex < botText.length) {
          setInterimBotText(prev => prev + botText.charAt(charIndex));
          charIndex++;
          setTimeout(typeChar, 40); // Typing speed in ms per character
        } else {
          // Typing animation finished. Now add the full message to the chat history.
          addMessage('assistant', botText);
          setInterimBotText(''); // Clear interim text once added to permanent messages
        }
      };
      typeChar();

      // Await TTS response and play audio
      const ttsResponse = await ttsResponsePromise;
      const audioData = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      
      if (audioData) {
        await playAudioChunk(audioData); // This function will handle setting SPEAKING state and eventually IDLE.
      } else {
        // If no audio, ensure bot state transitions to IDLE once typing is done.
        // The `typeChar` loop, once finished, sets the final message and clears interimText.
        // We'll rely on the fact that `playAudioChunk` (if called) handles IDLE.
        // If no audio, and typing is already finished (checked by charIndex), set IDLE.
        if (charIndex >= botText.length) { // Check if typing already finished
            setBotState(BotState.IDLE);
        }
      }

    } catch (e) {
      handleApiError(e);
      setInterimBotText('');
      setBotState(BotState.IDLE);
    }
  };

  const addMessage = (role: 'user' | 'assistant', text: string) => {
    setMessages(prev => [...prev, { id: Math.random().toString(36).substring(7), role, text, timestamp: Date.now() }]);
  };

  if (hasKey === false) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 ${isDarkMode ? 'bg-slate-950' : 'bg-green-50'}`}>
        <div className={`max-w-md w-full p-8 rounded-[3rem] shadow-2xl border transition-all ${isDarkMode ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-green-100 text-slate-800'}`}>
          <div className="flex flex-col items-center text-center gap-6">
            <div className="bg-amber-100 p-4 rounded-full text-amber-600">
              <Key size={48} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-2xl font-black mb-2">¡Configura tu clave!</h2>
              <p className="text-sm font-medium opacity-70">Para que Broti pueda hablar contigo, necesitamos una clave de API válida de Google AI Studio con facturación habilitada.</p>
            </div>
            <button 
              onClick={handleSelectKey}
              className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-4 px-6 rounded-2xl flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-95"
            >
              Seleccionar Clave de API
            </button>
            <a 
              href="https://ai.google.dev/gemini-api/docs/billing" 
              target="_blank" 
              className="flex items-center gap-1 text-xs font-bold text-blue-500 hover:underline"
            >
              Documentación de facturación <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </div>
    );
  }

  const themeClasses = isDarkMode ? "bg-[#0a1a0f] text-slate-100" : "bg-[#f1fcf4] text-slate-800";
  const cardClasses = isDarkMode ? "bg-slate-900/80 border-slate-800" : "bg-white/80 border-white";

  return (
    <div className={`min-h-screen ${themeClasses} flex flex-col font-sans transition-colors duration-500`}>
      <header className={`${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white/90 border-green-100'} backdrop-blur-md border-b p-4 sticky top-0 z-30 flex justify-between items-center shadow-sm`}>
        <div className="flex items-center gap-3">
          <div className="bg-green-500 p-2.5 rounded-2xl shadow-lg">
            <Sprout className="text-white w-6 h-6" />
          </div>
          <div>
            <h1 className={`font-bold text-xl ${isDarkMode ? 'text-green-400' : 'text-green-900'}`}>Broti</h1>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setIsDarkMode(!isDarkMode)} className={`p-2.5 rounded-full transition-all ${isDarkMode ? 'bg-slate-800 text-yellow-400' : 'bg-green-50 text-green-600'}`}>
            {isDarkMode ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <button onClick={() => setIsAudioEnabled(!isAudioEnabled)} className={`p-2.5 rounded-full transition-all ${isAudioEnabled ? 'bg-green-50 text-green-600' : 'bg-slate-100 text-slate-400'}`}>
            {isAudioEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>
          <button onClick={() => { cleanup(); setMessages([{ id: 'reset', role: 'assistant', text: '¡Huerto reiniciado! 🌱', timestamp: Date.now() }]); }} className="p-2.5 rounded-full bg-slate-50 text-slate-400 hover:text-red-500">
            <Trash2 size={20} />
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col md:flex-row max-w-6xl mx-auto w-full p-4 md:p-6 gap-6 overflow-hidden relative z-10">
        <div className={`flex flex-col items-center justify-center backdrop-blur-sm rounded-[3rem] p-8 shadow-2xl md:w-5/12 border transition-colors duration-500 ${cardClasses}`}>
          <BrotiAvatar state={botState} />
          <div className={`mt-8 px-8 py-4 rounded-[2rem] text-sm font-black uppercase tracking-widest transition-all ${isRecording ? 'bg-red-500 text-white animate-pulse' : 'bg-green-600 text-white shadow-xl'}`}>
            {isRecording ? '¡Te escucho!' : botState === BotState.SPEAKING ? 'Broti hablando...' : 'Pulsa para hablar'}
          </div>
        </div>

        <div className={`flex-1 flex flex-col backdrop-blur-md rounded-[3rem] overflow-hidden border shadow-2xl transition-colors duration-500 ${cardClasses}`}>
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-2`}>
                <div className={`max-w-[85%] p-5 rounded-[2rem] shadow-sm ${msg.role === 'user' ? "bg-green-600 text-white rounded-tr-none" : (isDarkMode ? "bg-slate-800 text-slate-100 border-slate-700" : "bg-white text-slate-700 border-green-50")}`}>
                  <p className="text-sm md:text-base font-bold leading-relaxed">{msg.text}</p>
                </div>
              </div>
            ))}
            {interimBotText && (
              <div className="flex justify-start animate-in fade-in">
                <div className={`max-w-[85%] p-5 rounded-[2rem] rounded-tl-none border shadow-sm ${isDarkMode ? "bg-slate-800 text-slate-100 border-slate-700" : "bg-white text-slate-700 border-green-50"}`}>
                  <p className="text-sm md:text-base font-bold leading-relaxed">{interimBotText}</p>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div className={`p-6 border-t ${isDarkMode ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-green-50'}`}>
            <div className="flex items-center gap-4">
              <button 
                onClick={handleVoiceInteraction} 
                className={`w-16 h-16 rounded-[2rem] flex items-center justify-center shadow-xl transition-all ${isRecording ? 'bg-red-500 text-white' : 'bg-green-600 text-white hover:bg-green-700'}`}
              >
                {isRecording ? <MicOff size={28} /> : <Mic size={28} />}
              </button>
              <div className="flex-1 flex gap-2">
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendText()}
                  disabled={isRecording}
                  placeholder={isRecording ? "Dime lo que piensas..." : "¿Cómo riego mis plantas?"}
                  className={`w-full border-2 border-transparent focus:border-green-300 rounded-[2.5rem] px-8 py-5 outline-none font-bold text-sm md:text-base transition-colors ${isDarkMode ? 'bg-slate-800 text-slate-100' : 'bg-green-50/50 text-slate-700'}`}
                />
                <button 
                  onClick={handleSendText} 
                  disabled={!inputText.trim() || isRecording || botState === BotState.THINKING}
                  className="w-16 h-16 bg-blue-500 hover:bg-blue-600 disabled:opacity-30 text-white rounded-[2rem] flex items-center justify-center shadow-xl transition-transform active:scale-95"
                >
                  <Send size={24} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className={`p-4 text-center text-[10px] font-black uppercase tracking-[0.2em] z-10 ${isDarkMode ? 'text-green-900/50' : 'text-green-900/30'}`}>
        Broti AI • El Robot Jardinero • 2025
      </footer>
    </div>
  );
};

export default App;
