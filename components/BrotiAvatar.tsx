
import React, { useEffect, useState } from 'react';
import { BotState } from '../types';

interface BrotiAvatarProps {
  state: BotState;
}

const BrotiAvatar: React.FC<BrotiAvatarProps> = ({ state }) => {
  const [blink, setBlink] = useState(false);
  const [mouthPhase, setMouthPhase] = useState(0);
  const [gesturePhase, setGesturePhase] = useState(0);

  useEffect(() => {
    const blinkInterval = setInterval(() => {
      setBlink(true);
      setTimeout(() => setBlink(false), 150);
    }, 4000);
    return () => clearInterval(blinkInterval);
  }, []);

  useEffect(() => {
    if (state === BotState.SPEAKING) {
      const mouthInterval = setInterval(() => {
        setMouthPhase(p => (p + 1) % 4);
      }, 120);
      const gestureInterval = setInterval(() => {
        setGesturePhase(p => (p + 1) % 20);
      }, 50);
      return () => {
        clearInterval(mouthInterval);
        clearInterval(gestureInterval);
      };
    } else {
      setMouthPhase(0);
      setGesturePhase(0);
    }
  }, [state]);

  const isSpeaking = state === BotState.SPEAKING;
  const isThinking = state === BotState.THINKING;
  const isListening = state === BotState.LISTENING;

  // Cálculos de transformaciones dinámicas
  const headTilt = isThinking ? "rotate(-8 100 80)" : isListening ? "scale(1.05) translate(0 -2)" : "";
  const leftArmRotation = isSpeaking ? `rotate(${Math.sin(gesturePhase * 0.5) * 15 - 10} 65 150)` : "";
  const rightArmRotation = isSpeaking ? `rotate(${Math.cos(gesturePhase * 0.5) * 20 + 10} 135 150)` : "";

  return (
    <div className="relative w-80 h-80 flex items-center justify-center transition-all duration-500">
      <svg
        viewBox="0 0 200 200"
        className="w-full h-full drop-shadow-[0_20px_40px_rgba(34,197,94,0.3)]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="robotBody" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id="visorGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>
          <radialGradient id="eyeGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#86efac" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
          </radialGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="2" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Grupo de Cabeza con Inclinación */}
        <g transform={headTilt} className="transition-transform duration-700 ease-in-out">
          {/* Antena */}
          <path d="M100 40V20" stroke="#64748b" strokeWidth="4" strokeLinecap="round" />
          <circle 
            cx="100" 
            cy="15" 
            r="8" 
            fill={isThinking ? "#f59e0b" : isListening ? "#ef4444" : "#22c55e"} 
            className={(isThinking || isListening) ? "animate-pulse" : ""}
            filter="url(#glow)"
          />

          {/* Cabeza Principal */}
          <rect x="45" y="40" width="110" height="95" rx="35" fill="url(#robotBody)" stroke="#334155" strokeWidth="2" />
          <rect x="55" y="55" width="90" height="55" rx="15" fill="url(#visorGrad)" />

          {/* Cejas Expresivas */}
          <g className="transition-all duration-500">
            {/* Izquierda */}
            <path 
              d={isThinking ? "M68 65 Q75 75 82 65" : isListening ? "M65 58 Q75 50 85 58" : "M70 65 H85"} 
              stroke="#94a3b8" strokeWidth="4" strokeLinecap="round"
              fill="none"
              className="transition-all duration-300"
            />
            {/* Derecha */}
            <path 
              d={isThinking ? "M118 60 Q125 55 132 60" : isListening ? "M115 58 Q125 50 135 58" : "M115 65 H130"} 
              stroke="#94a3b8" strokeWidth="4" strokeLinecap="round"
              fill="none"
              className="transition-all duration-300"
            />
          </g>

          {/* Ojos */}
          <g>
            {/* Ojo Izquierdo */}
            {!blink ? (
              <g transform={isListening ? "scale(1.2) translate(-12 -15)" : ""}>
                <circle cx="77" cy="82" r="12" fill="url(#eyeGlow)" opacity="0.4" />
                <rect x="73" y="78" width="8" height="8" rx="2" fill="#4ade80" className={isThinking ? "animate-spin" : ""} style={{ transformOrigin: '77px 82px' }} />
              </g>
            ) : (
              <rect x="72" y="81" width="10" height="2" rx="1" fill="#4ade80" />
            )}

            {/* Ojo Derecho */}
            {!blink ? (
              <g transform={isListening ? "scale(1.2) translate(-22 -15)" : ""}>
                <circle cx="123" cy="82" r="12" fill="url(#eyeGlow)" opacity="0.4" />
                <rect x="119" y="78" width="8" height="8" rx="2" fill="#4ade80" className={isThinking ? "animate-bounce" : ""} />
              </g>
            ) : (
              <rect x="118" y="81" width="10" height="2" rx="1" fill="#4ade80" />
            )}
          </g>

          {/* Boca animada */}
          <g transform="translate(80, 115)">
            {isSpeaking ? (
              <path 
                d={`M0 0 Q10 ${mouthPhase * 5} 20 0 Q30 ${-mouthPhase * 5} 40 0`} 
                stroke="#4ade80" strokeWidth="5" strokeLinecap="round"
              />
            ) : isThinking ? (
              <path d="M10 2 Q20 0 30 2" stroke="#4ade80" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
            ) : (
              <rect x="10" y="-1" width="20" height="3" rx="1.5" fill="#4ade80" opacity="0.4" />
            )}
          </g>
        </g>

        {/* Cuerpo */}
        <rect x="65" y="135" width="70" height="50" rx="18" fill="url(#robotBody)" stroke="#334155" strokeWidth="2" />
        <circle cx="100" cy="160" r="16" fill="#1e293b" />
        {/* Logo de hoja en el pecho */}
        <path d="M100 168C100 168 110 160 100 148C90 160 100 168 100 168Z" fill="#22c55e" className={isListening ? "animate-pulse" : ""} />

        {/* Brazos con Gestos de Explicación */}
        <g>
          {/* Brazo Izquierdo */}
          <g transform={leftArmRotation} className="transition-transform duration-200">
            <path d="M65 150L30 165" stroke="#475569" strokeWidth="10" strokeLinecap="round" />
            {/* Mano/Pinza */}
            <path d="M30 165L22 158M30 165L22 172" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
          </g>

          {/* Brazo Derecho */}
          <g transform={rightArmRotation} className="transition-transform duration-200">
            <path d="M135 150L170 165" stroke="#475569" strokeWidth="10" strokeLinecap="round" />
            {/* Mano con Planta (Broti siempre lleva algo) */}
            <g transform="translate(170, 155)">
              <circle cx="0" cy="0" r="5" fill="#facc15" />
              <path d="M0 5V15" stroke="#22c55e" strokeWidth="3" />
              <path d="M0 10Q5 5 10 10" stroke="#22c55e" strokeWidth="2" fill="none" />
              <path d="M0 10Q-5 5 -10 10" stroke="#22c55e" strokeWidth="2" fill="none" />
            </g>
          </g>
        </g>

        {/* Suelo/Sombra */}
        <ellipse cx="100" cy="195" rx="60" ry="5" fill="#064e3b" opacity="0.2" />
      </svg>
    </div>
  );
};

export default BrotiAvatar;
