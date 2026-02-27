/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Play, Pause, RotateCcw, Zap, Thermometer, Droplets, Info } from 'lucide-react';

// --- Types & Constants ---

interface Point {
  x: number;
  y: number;
}

enum ParticleType {
  Cu2Plus = 'Cu2+',
  AgPlus = 'Ag+',
  NO3Minus = 'NO3-',
  NH4Plus = 'NH4+',
  Electron = 'e-',
  CuAtom = 'Cu',
  AgAtom = 'Ag'
}

const COLORS = {
  Cu2Plus: '#3b82f6', // Bright Blue
  AgPlus: '#94a3b8',  // Light Slate/Silver
  NO3Minus: '#10b981', // Emerald Green
  NH4Plus: '#8b5cf6',  // Violet
  Electron: '#fbbf24', // Amber/Yellow
  CuElectrode: '#c2410c', // Dark Orange/Copper
  AgElectrode: '#94a3b8', // Silver/Gray
  SolutionCu: 'rgba(59, 130, 246, 0.2)',
  SolutionAg: 'rgba(203, 213, 225, 0.1)',
  Wire: 'rgba(255, 255, 255, 0.3)',
  LampOff: '#4b5563',
  LampOn: '#fef08a',
};

// --- Simulation Engine Classes ---

class Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  type: ParticleType;
  color: string;
  opacity: number = 1;

  constructor(x: number, y: number, type: ParticleType, color: string, radius: number = 4) {
    this.x = x;
    this.y = y;
    this.type = type;
    this.color = color;
    this.radius = radius;
    this.vx = (Math.random() - 0.5) * 1.5;
    this.vy = (Math.random() - 0.5) * 1.5;
  }

  update(bounds: { x: number, y: number, w: number, h: number }) {
    // Brownian motion jitter
    this.vx += (Math.random() - 0.5) * 0.2;
    this.vy += (Math.random() - 0.5) * 0.2;
    
    // Speed limit
    const speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    if (speed > 2) {
      this.vx = (this.vx / speed) * 2;
      this.vy = (this.vy / speed) * 2;
    }

    this.x += this.vx;
    this.y += this.vy;

    // Boundary collision
    if (this.x < bounds.x + this.radius) { this.x = bounds.x + this.radius; this.vx *= -1; }
    if (this.x > bounds.x + bounds.w - this.radius) { this.x = bounds.x + bounds.w - this.radius; this.vx *= -1; }
    if (this.y < bounds.y + this.radius) { this.y = bounds.y + this.radius; this.vy *= -1; }
    if (this.y > bounds.y + bounds.h - this.radius) { this.y = bounds.y + bounds.h - this.radius; this.vy *= -1; }
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.globalAlpha = this.opacity;
    ctx.fill();
    ctx.globalAlpha = 1;
    
    // Label for larger particles
    if (this.radius > 3) {
      ctx.font = '8px Inter';
      ctx.fillStyle = 'white';
      ctx.textAlign = 'center';
      ctx.fillText(this.type, this.x, this.y + 3);
    }
  }
}

class ElectronPath {
  points: Point[];
  progress: number = 0;
  speed: number = 0.005;

  constructor(points: Point[]) {
    this.points = points;
  }

  update(speedFactor: number) {
    this.progress += this.speed * speedFactor;
    if (this.progress > 1) this.progress = 0;
  }

  getPosition(): Point {
    const totalSegments = this.points.length - 1;
    const segment = Math.floor(this.progress * totalSegments);
    const segmentProgress = (this.progress * totalSegments) % 1;
    
    const p1 = this.points[Math.min(segment, totalSegments)];
    const p2 = this.points[Math.min(segment + 1, totalSegments)];
    
    if (!p2) return p1;

    return {
      x: p1.x + (p2.x - p1.x) * segmentProgress,
      y: p1.y + (p2.y - p1.y) * segmentProgress
    };
  }
}

// --- Main Component ---

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [cuConc, setCuConc] = useState(0.1); // mol/L
  const [agConc, setAgConc] = useState(0.1); // mol/L
  const [resistance, setResistance] = useState(50); // arbitrary
  
  // Simulation State Refs (to avoid re-renders during animation)
  const particlesRef = useRef<Particle[]>([]);
  const electronsRef = useRef<ElectronPath[]>([]);
  const frameIdRef = useRef<number>(0);
  const lastReactionTimeRef = useRef<number>(0);
  const cuMassRef = useRef<number>(1.0);
  const agMassRef = useRef<number>(1.0);

  // Constants for layout
  const layout = {
    beakerWidth: 200,
    beakerHeight: 180,
    beakerY: 250,
    leftBeakerX: 100,
    rightBeakerX: 450,
    electrodeWidth: 30,
    electrodeHeight: 150,
    saltBridgeWidth: 150,
  };

  // Calculate theoretical values
  const E0_Cu = 0.34;
  const E0_Ag = 0.80;
  const voltage = useMemo(() => {
    // Nernst Equation: E = (E0_Ag - E0_Cu) - (0.0592 / 2) * log10([Cu2+] / [Ag+]^2)
    const standardE = E0_Ag - E0_Cu;
    const nernst = (0.0592 / 2) * Math.log10(cuConc / Math.pow(agConc, 2));
    return Math.max(0, standardE - nernst);
  }, [cuConc, agConc]);

  const current = useMemo(() => {
    return isRunning ? (voltage / (resistance / 100 + 0.1)) : 0;
  }, [voltage, resistance, isRunning]);

  // Initialize simulation
  const initSimulation = () => {
    const particles: Particle[] = [];
    
    // Add initial Cu2+ ions
    for (let i = 0; i < cuConc * 100; i++) {
      particles.push(new Particle(
        layout.leftBeakerX + Math.random() * layout.beakerWidth,
        layout.beakerY + Math.random() * layout.beakerHeight,
        ParticleType.Cu2Plus,
        COLORS.Cu2Plus
      ));
    }

    // Add initial Ag+ ions
    for (let i = 0; i < agConc * 100; i++) {
      particles.push(new Particle(
        layout.rightBeakerX + Math.random() * layout.beakerWidth,
        layout.beakerY + Math.random() * layout.beakerHeight,
        ParticleType.AgPlus,
        COLORS.AgPlus
      ));
    }

    particlesRef.current = particles;
    electronsRef.current = [];
    cuMassRef.current = 1.0;
    agMassRef.current = 1.0;
  };

  useEffect(() => {
    initSimulation();
    return () => cancelAnimationFrame(frameIdRef.current);
  }, []);

  // Animation Loop
  const animate = (time: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // --- Draw Static Elements ---
    
    // Beakers
    const drawBeaker = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
    };

    drawBeaker(layout.leftBeakerX, layout.beakerY, layout.beakerWidth, layout.beakerHeight, COLORS.SolutionCu);
    drawBeaker(layout.rightBeakerX, layout.beakerY, layout.beakerWidth, layout.beakerHeight, COLORS.SolutionAg);

    // Electrodes
    const cuElectrodeX = layout.leftBeakerX + layout.beakerWidth / 2 - layout.electrodeWidth / 2;
    const agElectrodeX = layout.rightBeakerX + layout.beakerWidth / 2 - layout.electrodeWidth / 2;
    const electrodeY = layout.beakerY - 50;

    // Draw Cu Electrode (Corrosion effect: gets thinner and jagged)
    const currentCuWidth = layout.electrodeWidth * cuMassRef.current;
    const corrosionLevel = 1 - cuMassRef.current;
    const cuX = cuElectrodeX + (layout.electrodeWidth - currentCuWidth) / 2;
    
    ctx.save();
    ctx.fillStyle = COLORS.CuElectrode;
    if (corrosionLevel < 0.05) {
      ctx.fillRect(cuX, electrodeY, currentCuWidth, layout.electrodeHeight);
    } else {
      // Draw jagged edges for corrosion
      ctx.beginPath();
      const segments = 15;
      const segHeight = layout.electrodeHeight / segments;
      
      // Left side
      ctx.moveTo(cuX, electrodeY);
      for (let i = 1; i <= segments; i++) {
        const jitter = (Math.random() - 0.5) * 8 * corrosionLevel;
        ctx.lineTo(cuX + jitter, electrodeY + i * segHeight);
      }
      
      // Bottom
      ctx.lineTo(cuX + currentCuWidth, electrodeY + layout.electrodeHeight);
      
      // Right side
      for (let i = segments - 1; i >= 0; i--) {
        const jitter = (Math.random() - 0.5) * 8 * corrosionLevel;
        ctx.lineTo(cuX + currentCuWidth + jitter, electrodeY + i * segHeight);
      }
      ctx.closePath();
      ctx.fill();

      // Add "pitting" spots
      for (let i = 0; i < 15 * corrosionLevel; i++) {
        ctx.beginPath();
        ctx.arc(
          cuX + Math.random() * currentCuWidth, 
          electrodeY + Math.random() * layout.electrodeHeight, 
          1 + Math.random() * 2, 0, Math.PI * 2
        );
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fill();
      }
    }
    ctx.restore();
    
    // Draw Ag Electrode (Formation effect: gets thicker)
    const currentAgWidth = layout.electrodeWidth * agMassRef.current;
    ctx.fillStyle = COLORS.AgElectrode;
    ctx.fillRect(
      agElectrodeX + (layout.electrodeWidth - currentAgWidth) / 2, 
      electrodeY, 
      currentAgWidth, 
      layout.electrodeHeight
    );

    // Wire
    ctx.beginPath();
    ctx.moveTo(cuElectrodeX + layout.electrodeWidth / 2, electrodeY);
    ctx.lineTo(cuElectrodeX + layout.electrodeWidth / 2, 50);
    ctx.lineTo(agElectrodeX + layout.electrodeWidth / 2, 50);
    ctx.lineTo(agElectrodeX + layout.electrodeWidth / 2, electrodeY);
    ctx.strokeStyle = COLORS.Wire;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Lamp
    const lampX = (cuElectrodeX + agElectrodeX) / 2 + layout.electrodeWidth / 2;
    const lampY = 50;
    ctx.beginPath();
    ctx.arc(lampX, lampY, 15, 0, Math.PI * 2);
    ctx.fillStyle = current > 0.01 ? COLORS.LampOn : COLORS.LampOff;
    if (current > 0.01) {
      ctx.shadowBlur = 20;
      ctx.shadowColor = COLORS.LampOn;
    }
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Salt Bridge
    ctx.beginPath();
    ctx.moveTo(layout.leftBeakerX + 50, layout.beakerY + 50);
    ctx.lineTo(layout.leftBeakerX + 50, layout.beakerY - 30);
    ctx.lineTo(layout.rightBeakerX + layout.beakerWidth - 50, layout.beakerY - 30);
    ctx.lineTo(layout.rightBeakerX + layout.beakerWidth - 50, layout.beakerY + 50);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 20;
    ctx.stroke();

    // Labels
    ctx.font = 'bold 14px Inter';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.fillText('ANODE (-)', cuElectrodeX + 15, electrodeY - 10);
    ctx.fillText('CATHODE (+)', agElectrodeX + 15, electrodeY - 10);
    ctx.font = '12px Inter';
    ctx.fillText('Cu(s) → Cu²⁺ + 2e⁻', cuElectrodeX + 15, electrodeY + layout.electrodeHeight + 20);
    ctx.fillText('Ag⁺ + e⁻ → Ag(s)', agElectrodeX + 15, electrodeY + layout.electrodeHeight + 20);
    
    ctx.font = 'italic 10px Inter';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`Masse: ${(cuMassRef.current * 100).toFixed(1)}%`, cuElectrodeX + 15, electrodeY + layout.electrodeHeight + 35);
    ctx.fillText(`Masse: ${(agMassRef.current * 100).toFixed(1)}%`, agElectrodeX + 15, electrodeY + layout.electrodeHeight + 35);

    if (isRunning && current > 0.01) {
      ctx.font = 'bold 10px Inter';
      ctx.fillStyle = '#f87171'; // Reddish for corrosion
      ctx.fillText('CORROSION', cuElectrodeX + 15, electrodeY + 20);
      ctx.fillStyle = '#60a5fa'; // Bluish for deposition
      ctx.fillText('DÉPÔT', agElectrodeX + 15, electrodeY + 20);
    }

    // --- Simulation Logic ---

    if (isRunning) {
      // Reaction Rate based on current
      const reactionInterval = 1000 / (current * 50 + 1); 
      if (time - lastReactionTimeRef.current > reactionInterval) {
        lastReactionTimeRef.current = time;

        // 1. Anode: Cu atom becomes Cu2+ ion
        particlesRef.current.push(new Particle(
          cuElectrodeX + Math.random() * layout.electrodeWidth,
          layout.beakerY + Math.random() * 50,
          ParticleType.Cu2Plus,
          COLORS.Cu2Plus
        ));

        // 2. Cathode: Ag+ ion becomes Ag atom (remove an Ag+ ion)
        const agIndex = particlesRef.current.findIndex(p => p.type === ParticleType.AgPlus);
        if (agIndex !== -1) {
          particlesRef.current.splice(agIndex, 1);
        }

        // 3. Salt Bridge Migration
        // NO3- to Anode
        particlesRef.current.push(new Particle(
          layout.leftBeakerX + 50,
          layout.beakerY + 20,
          ParticleType.NO3Minus,
          COLORS.NO3Minus
        ));
        // NH4+ to Cathode
        particlesRef.current.push(new Particle(
          layout.rightBeakerX + layout.beakerWidth - 50,
          layout.beakerY + 20,
          ParticleType.NH4Plus,
          COLORS.NH4Plus
        ));

        // 4. Electrons
        const pathPoints = [
          { x: cuElectrodeX + layout.electrodeWidth / 2, y: electrodeY },
          { x: cuElectrodeX + layout.electrodeWidth / 2, y: 50 },
          { x: agElectrodeX + layout.electrodeWidth / 2, y: 50 },
          { x: agElectrodeX + layout.electrodeWidth / 2, y: electrodeY }
        ];
        electronsRef.current.push(new ElectronPath(pathPoints));

        // 5. Update Electrode Masses
        cuMassRef.current = Math.max(0.2, cuMassRef.current - 0.001);
        agMassRef.current = Math.min(2.0, agMassRef.current + 0.001);
      }
    }

    // Update & Draw Particles
    particlesRef.current.forEach((p, index) => {
      const bounds = p.x < layout.rightBeakerX 
        ? { x: layout.leftBeakerX, y: layout.beakerY, w: layout.beakerWidth, h: layout.beakerHeight }
        : { x: layout.rightBeakerX, y: layout.beakerY, w: layout.beakerWidth, h: layout.beakerHeight };
      
      p.update(bounds);
      p.draw(ctx);

      // Limit particle count for performance
      if (particlesRef.current.length > 400) {
        particlesRef.current.shift();
      }
    });

    // Update & Draw Electrons
    electronsRef.current.forEach((e, index) => {
      e.update(current * 2);
      const pos = e.getPosition();
      
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.Electron;
      ctx.fill();

      if (e.progress >= 0.99) {
        electronsRef.current.splice(index, 1);
      }
    });

    frameIdRef.current = requestAnimationFrame(animate);
  };

  useEffect(() => {
    if (isRunning) {
      frameIdRef.current = requestAnimationFrame(animate);
    } else {
      cancelAnimationFrame(frameIdRef.current);
      // Still draw once to show static state
      requestAnimationFrame(animate);
    }
    return () => cancelAnimationFrame(frameIdRef.current);
  }, [isRunning]);

  const handleReset = () => {
    setIsRunning(false);
    initSimulation();
  };

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-200 font-sans p-4 md:p-8 flex flex-col items-center">
      {/* Header */}
      <header className="w-full max-w-5xl mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-4xl font-bold tracking-tight text-white flex items-center gap-3">
            <Zap className="text-amber-400 w-8 h-8" />
            Pile Voltaïque <span className="text-slate-500 font-light">Cu / Ag</span>
          </h1>
          <p className="text-slate-400 mt-1 italic font-serif">Simulation électrochimique interactive</p>
        </div>
        
        <div className="flex gap-4 bg-slate-800/50 p-4 rounded-2xl border border-slate-700 backdrop-blur-sm">
          <div className="text-center px-4 border-r border-slate-700">
            <span className="block text-[10px] uppercase tracking-widest text-slate-500 font-bold">Tension</span>
            <span className="text-2xl font-mono text-emerald-400">{voltage.toFixed(3)} V</span>
          </div>
          <div className="text-center px-4">
            <span className="block text-[10px] uppercase tracking-widest text-slate-500 font-bold">Intensité</span>
            <span className="text-2xl font-mono text-amber-400">{current.toFixed(3)} A</span>
          </div>
        </div>
      </header>

      {/* Main Simulation Area */}
      <main className="relative w-full max-w-5xl aspect-[16/9] bg-slate-900 rounded-3xl border border-slate-800 shadow-2xl overflow-hidden mb-8">
        <canvas 
          ref={canvasRef} 
          width={800} 
          height={500} 
          className="w-full h-full cursor-crosshair"
        />
        
        {/* Legend Overlay */}
        <div className="absolute top-4 right-4 bg-black/40 backdrop-blur-md p-4 rounded-xl border border-white/10 text-xs space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.Cu2Plus }}></div>
            <span>Cu²⁺ (Ions Cuivre)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.AgPlus }}></div>
            <span>Ag⁺ (Ions Argent)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.NO3Minus }}></div>
            <span>NO₃⁻ (Ions Nitrate)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.NH4Plus }}></div>
            <span>NH₄⁺ (Ions Ammonium)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.Electron }}></div>
            <span>e⁻ (Électrons)</span>
          </div>
        </div>

        {/* Info Tooltip */}
        <div className="absolute bottom-4 left-4 group">
          <div className="bg-slate-800/80 p-2 rounded-full cursor-help hover:bg-slate-700 transition-colors">
            <Info className="w-5 h-5 text-slate-400" />
          </div>
          <div className="absolute bottom-full left-0 mb-2 w-64 p-4 bg-slate-800 border border-slate-700 rounded-xl shadow-xl opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none text-sm leading-relaxed">
            <p className="font-bold text-white mb-1">Comment ça marche ?</p>
            <p>Le cuivre s'oxyde à l'anode, libérant des électrons qui circulent vers la cathode via le fil. L'argent se réduit à la cathode en captant ces électrons. Le pont salin assure l'électroneutralité.</p>
          </div>
        </div>
      </main>

      {/* Controls Panel */}
      <section className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Playback Controls */}
        <div className="bg-slate-800/40 p-6 rounded-2xl border border-slate-700 flex flex-col justify-center items-center gap-4">
          <div className="flex gap-4">
            <button 
              onClick={() => setIsRunning(!isRunning)}
              className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${
                isRunning ? 'bg-rose-500 hover:bg-rose-600' : 'bg-emerald-500 hover:bg-emerald-600'
              } shadow-lg shadow-black/20`}
            >
              {isRunning ? <Pause className="fill-white" /> : <Play className="fill-white ml-1" />}
            </button>
            <button 
              onClick={handleReset}
              className="w-14 h-14 rounded-full bg-slate-700 hover:bg-slate-600 flex items-center justify-center transition-all shadow-lg shadow-black/20"
            >
              <RotateCcw className="text-white" />
            </button>
          </div>
          <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Contrôles de Simulation</span>
        </div>

        {/* Sliders */}
        <div className="md:col-span-2 bg-slate-800/40 p-6 rounded-2xl border border-slate-700 grid grid-cols-1 sm:grid-cols-2 gap-8">
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <Droplets className="w-3 h-3 text-blue-400" /> [Cu²⁺] Initial
              </label>
              <span className="font-mono text-blue-400">{cuConc.toFixed(2)} M</span>
            </div>
            <input 
              type="range" min="0.01" max="2.0" step="0.01" value={cuConc}
              onChange={(e) => setCuConc(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
            />
            
            <div className="flex justify-between items-center">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <Droplets className="w-3 h-3 text-slate-300" /> [Ag⁺] Initial
              </label>
              <span className="font-mono text-slate-300">{agConc.toFixed(2)} M</span>
            </div>
            <input 
              type="range" min="0.01" max="2.0" step="0.01" value={agConc}
              onChange={(e) => setAgConc(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-slate-400"
            />
          </div>

          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <label className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                <Thermometer className="w-3 h-3 text-rose-400" /> Résistance
              </label>
              <span className="font-mono text-rose-400">{resistance} Ω</span>
            </div>
            <input 
              type="range" min="10" max="200" step="1" value={resistance}
              onChange={(e) => setResistance(parseInt(e.target.value))}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-rose-500"
            />
            
            <div className="p-3 bg-slate-900/50 rounded-xl border border-white/5 text-[10px] leading-relaxed text-slate-500 italic">
              Note: La tension est calculée via l'équation de Nernst à 25°C. L'intensité dépend de la résistance du circuit extérieur.
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-12 text-slate-600 text-[10px] uppercase tracking-[0.2em] font-bold">
        Visualisation Scientifique &copy; 2026 &bull; Pile de Volta Cu-Ag
      </footer>
    </div>
  );
}
