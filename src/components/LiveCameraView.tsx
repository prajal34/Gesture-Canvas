import { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { RefreshCw, CameraOff } from 'lucide-react';

const COLORS = ['#2ECC71', '#E74C3C', '#3498DB', '#F1C40F', '#FFFFFF'];
const SKELETON_COLORS: Record<HandState, string> = {
  IDLE: '#9B9992', // Gray
  DRAWING: '#2ECC71', // Green
  PALETTE: '#3498DB', // Blue
  UNDO: '#E74C3C', // Red for Undo
};

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]
];

type HandState = 'IDLE' | 'DRAWING' | 'PALETTE' | 'UNDO';

export default function LiveCameraView() {
  const [isLoading, setIsLoading] = useState(true);
  const [errorError, setError] = useState<string | null>(null);
  
  const [bgMode, setBgMode] = useState<'camera' | 'black' | 'white'>('camera');
  const [colorIdx, setColorIdx] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  
  // State refs for continuous drawing loop
  const colorIdxRef = useRef(0);
  const bgModeRef = useRef(bgMode);
  
  const pathsRef = useRef<Array<{ points: {x: number, y: number}[], color: string }>>([]);
  const currentPathRef = useRef<{x: number, y: number}[] | null>(null);
  
  const handStateRef = useRef<HandState>('IDLE');
  const lockedHandednessRef = useRef<string | null>(null);
  const hoverColorRef = useRef<string | null>(null);
  const hoverStartRef = useRef<number>(0);
  const lastUndoTimeRef = useRef<number>(0);

  // Sync state refs
  useEffect(() => { bgModeRef.current = bgMode; }, [bgMode]);
  useEffect(() => { colorIdxRef.current = colorIdx; }, [colorIdx]);

  useEffect(() => {
    let landmarker: HandLandmarker;
    let animationFrameId: number;
    let stream: MediaStream;
    let lastVideoTime = -1;

    const init = async () => {
      try {
        setIsLoading(true);
        // Load MediaPipe WASM and Models
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
        );
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 2
        });

        // Initialize persistent drawing layer
        if (outputCanvasRef.current) {
          const w = 1280;
          const h = 720;
          outputCanvasRef.current.width = w;
          outputCanvasRef.current.height = h;
          
          drawingCanvasRef.current = document.createElement('canvas');
          drawingCanvasRef.current.width = w;
          drawingCanvasRef.current.height = h;
        }

        // Start Camera
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.onloadedmetadata = () => {
            videoRef.current?.play();
            setIsLoading(false);
            processFrame();
          };
        }
      } catch (err: any) {
        console.error(err);
        setError(err.name === 'NotAllowedError' 
            ? 'Camera access denied. Please allow camera permissions to use the live tracker.' 
            : 'Error loading AI models. Please refresh and try again.');
        setIsLoading(false);
      }
    };

    const processFrame = () => {
      if (!videoRef.current || !outputCanvasRef.current || !drawingCanvasRef.current || !landmarker) return;

      const video = videoRef.current;
      const canvas = outputCanvasRef.current;
      const ctx = canvas.getContext('2d');
      const drawCtx = drawingCanvasRef.current.getContext('2d');
      
      if (!ctx || !drawCtx) return;

      const w = canvas.width;
      const h = canvas.height;

      // Handle video frame processing
      let results: any = null;
      if (video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        let startTimeMs = performance.now();
        results = landmarker.detectForVideo(video, startTimeMs);
      }

      // 1. Draw Environment Background
      const currentBg = bgModeRef.current;
      if (currentBg === 'camera') {
        ctx.save();
        ctx.scale(-1, 1);
        ctx.translate(-w, 0);
        ctx.drawImage(video, 0, 0, w, h);
        ctx.restore();
      } else if (currentBg === 'black') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.fillStyle = '#FDFDFC'; // Studio white
        ctx.fillRect(0, 0, w, h);
      }

      // 2. Gesture Logic & Dominant Hand Lock
      let activeHandIndex = -1;
      if (results && results.landmarks && results.landmarks.length > 0) {
        if (!lockedHandednessRef.current) {
          activeHandIndex = 0;
          lockedHandednessRef.current = results.handednesses[0][0].categoryName; 
        } else {
          for (let i = 0; i < results.handednesses.length; i++) {
            if (results.handednesses[i][0].categoryName === lockedHandednessRef.current) {
               activeHandIndex = i; break;
            }
          }
        }
        if (activeHandIndex === -1 && results.landmarks.length > 0) {
          activeHandIndex = 0;
          lockedHandednessRef.current = results.handednesses[0][0].categoryName;
        }
      } else {
        lockedHandednessRef.current = null;
      }

      let newState: HandState = 'IDLE';

      if (activeHandIndex !== -1) {
        const lm = results.landmarks[activeHandIndex];
        
        // Convert normalized coordinates (mirroring X!)
        const ix = w - (lm[8].x * w);
        const iy = lm[8].y * h;

        // Note: Y coordinates inverted (0 is top, h is bottom)
        const isFingerUp = (tip: number, mcp: number) => lm[tip].y < lm[mcp].y;
        
        const indexUp = isFingerUp(8, 5);
        const middleUp = isFingerUp(12, 9);
        const ringUp = isFingerUp(16, 13);
        const pinkyUp = isFingerUp(20, 17);

        // Thumb clutch: compute distance from thumb tip to pinky base vs thumb base to pinky base
        const dThumbTip = Math.hypot(lm[4].x - lm[17].x, lm[4].y - lm[17].y);
        const dThumbBase = Math.hypot(lm[2].x - lm[17].x, lm[2].y - lm[17].y);
        const isThumbExtended = dThumbTip > dThumbBase * 1.5;

        const isOpenPalm = indexUp && middleUp && ringUp && pinkyUp && isThumbExtended;
        const isPinkyUpOnly = pinkyUp && !indexUp && !middleUp && !ringUp;
        const isDrawing = indexUp && isThumbExtended && !middleUp && !ringUp && !pinkyUp;

        if (isOpenPalm) newState = 'PALETTE';
        else if (isPinkyUpOnly) newState = 'UNDO';
        else if (isDrawing) newState = 'DRAWING';
        
        const now = performance.now();

        // Handle UNDO
        if (newState === 'UNDO') {
          if (now - lastUndoTimeRef.current > 1000) {
            pathsRef.current.pop();
            lastUndoTimeRef.current = now;
          }
        }

        // Handle DRAWING
        if (newState === 'DRAWING') {
          if (handStateRef.current !== 'DRAWING') {
            currentPathRef.current = [{x: ix, y: iy}];
          } else if (currentPathRef.current) {
            currentPathRef.current.push({x: ix, y: iy});
          }
        }

        // Handle PALETTE Selection (hover finger over color block for 1.5s)
        if (newState === 'PALETTE') {
          const P_SIZE = 80;
          const P_GAP = 20;
          const P_START_X = (w - (COLORS.length * P_SIZE + (COLORS.length - 1) * P_GAP)) / 2;
          const P_Y_POS = 100;
          
          let hoveredIndex = -1;
          for (let i=0; i<COLORS.length; i++) {
            const sx = P_START_X + i * (P_SIZE + P_GAP);
            if (ix >= sx && ix <= sx + P_SIZE && iy >= P_Y_POS && iy <= P_Y_POS + P_SIZE) {
              hoveredIndex = i;
              break;
            }
          }

          if (hoveredIndex !== -1) {
            if (hoverColorRef.current !== COLORS[hoveredIndex]) {
               hoverColorRef.current = COLORS[hoveredIndex];
               hoverStartRef.current = now;
            } else {
               const elapsed = now - hoverStartRef.current;
               if (elapsed > 1500) {
                 colorIdxRef.current = hoveredIndex;
                 setColorIdx(hoveredIndex);
               }
            }
          } else {
            hoverColorRef.current = null;
          }
        } else {
          hoverColorRef.current = null;
        }
      }

      // Save drawn path when ending drawing
      if (handStateRef.current === 'DRAWING' && newState !== 'DRAWING') {
        if (currentPathRef.current && currentPathRef.current.length > 0) {
          pathsRef.current.push({ points: currentPathRef.current, color: COLORS[colorIdxRef.current] });
          currentPathRef.current = null;
        }
      }
      
      handStateRef.current = newState;

      // 3. Render loop
      
      // Clear persistence drawing canvas context (since we re-render paths freshly)
      drawCtx.clearRect(0, 0, w, h);
      drawCtx.lineCap = 'round';
      drawCtx.lineJoin = 'round';
      drawCtx.lineWidth = 14;

      // Draw all old paths
      for (const path of pathsRef.current) {
        if (path.points.length === 0) continue;
        drawCtx.beginPath();
        drawCtx.strokeStyle = path.color;
        drawCtx.moveTo(path.points[0].x, path.points[0].y);
        for (let i = 1; i < path.points.length; i++) {
          drawCtx.lineTo(path.points[i].x, path.points[i].y);
        }
        drawCtx.stroke();
      }

      // Draw active path
      if (currentPathRef.current && currentPathRef.current.length > 0) {
        const pts = currentPathRef.current;
        drawCtx.beginPath();
        drawCtx.strokeStyle = COLORS[colorIdxRef.current];
        drawCtx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          drawCtx.lineTo(pts[i].x, pts[i].y);
        }
        drawCtx.stroke();
      }

      // Draw Palette if active
      if (newState === 'PALETTE') {
        const P_SIZE = 80;
        const P_GAP = 20;
        const P_START_X = (w - (COLORS.length * P_SIZE + (COLORS.length - 1) * P_GAP)) / 2;
        const P_Y_POS = 100;

        for (let i=0; i<COLORS.length; i++) {
          const sx = P_START_X + i * (P_SIZE + P_GAP);
          drawCtx.fillStyle = COLORS[i];
          drawCtx.fillRect(sx, P_Y_POS, P_SIZE, P_SIZE);
          
          drawCtx.lineWidth = 4;
          drawCtx.strokeStyle = colorIdxRef.current === i ? '#1D1D1D' : '#E5E2DA';
          drawCtx.strokeRect(sx, P_Y_POS, P_SIZE, P_SIZE);
          
          if (hoverColorRef.current === COLORS[i]) {
            const elapsed = Math.min(1500, performance.now() - hoverStartRef.current);
            const progress = elapsed / 1500;
            drawCtx.fillStyle = 'rgba(0,0,0,0.15)';
            drawCtx.fillRect(sx, P_Y_POS + P_SIZE * (1 - progress), P_SIZE, P_SIZE * progress);
          }
        }
      }

      // Draw 21-point hand skeleton
      if (activeHandIndex !== -1 && results.landmarks[activeHandIndex]) {
        drawCtx.lineWidth = 2;
        drawCtx.strokeStyle = 'rgba(255,255,255,0.7)';
        drawCtx.fillStyle = SKELETON_COLORS[newState] || SKELETON_COLORS.IDLE;
        
        const drawLm = results.landmarks[activeHandIndex];
        
        for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
          const p1 = drawLm[startIdx];
          const p2 = drawLm[endIdx];
          drawCtx.beginPath();
          drawCtx.moveTo(w - p1.x * w, p1.y * h);
          drawCtx.lineTo(w - p2.x * w, p2.y * h);
          drawCtx.stroke();
        }
        
        for (let i = 0; i < 21; i++) {
          const p = drawLm[i];
          drawCtx.beginPath();
          drawCtx.arc(w - p.x * w, p.y * h, 6, 0, 2*Math.PI);
          drawCtx.fill();
          drawCtx.stroke();
        }
      }

      ctx.drawImage(drawingCanvasRef.current, 0, 0);

      animationFrameId = requestAnimationFrame(processFrame);
    };

    init();

    return () => {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (landmarker) landmarker.close();
      if (stream) stream.getTracks().forEach(t => t.stop());
    };
  }, []);

  const clearCanvas = () => {
    pathsRef.current = [];
  };

  const undoLast = () => {
    pathsRef.current.pop();
  };

  return (
    <div className="flex h-full w-full relative bg-[#FDFDFC]">
      
      {/* Loading & Error Overlays */}
      {isLoading && !errorError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/90 backdrop-blur-sm">
          <RefreshCw className="w-8 h-8 text-[#1D1D1D] animate-spin mb-4" />
          <h3 className="text-lg font-medium text-[#1D1D1D]">Initializing Vision Engine...</h3>
        </div>
      )}

      {errorError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#F9F8F6]">
          <CameraOff className="w-10 h-10 text-[#E74C3C] mb-4" />
          <h3 className="text-lg font-medium text-[#1D1D1D]">Camera Access Blocked</h3>
          <p className="text-[#9B9992] text-sm mt-2 max-w-sm text-center">{errorError}</p>
        </div>
      )}

      {/* Sidebar Controls */}
      <div className="w-[280px] flex-shrink-0 border-r border-[#E5E2DA] bg-[#F9F8F6] p-8 flex flex-col overflow-y-auto">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9B9992] mb-4">
          Canvas Background
        </h3>
        
        <div className="flex flex-col gap-2 mb-10">
          <button
            onClick={() => setBgMode('camera')}
            className={`flex items-center w-full px-[14px] py-[10px] text-[13px] text-left rounded-lg transition-all ${
              bgMode === 'camera' 
                ? 'bg-[#FFFFFF] border border-[#1D1D1D] text-[#1D1D1D] shadow-[0_2px_4px_rgba(0,0,0,0.02)]' 
                : 'border border-[#E5E2DA] bg-transparent text-[#1D1D1D]'
            }`}
          >
            <span className="mr-[10px]">📷</span> Live Camera
          </button>
          <button
            onClick={() => setBgMode('black')}
            className={`flex items-center w-full px-[14px] py-[10px] text-[13px] text-left rounded-lg transition-all ${
              bgMode === 'black' 
                ? 'bg-[#FFFFFF] border border-[#1D1D1D] text-[#1D1D1D] shadow-[0_2px_4px_rgba(0,0,0,0.02)]' 
                : 'border border-[#E5E2DA] bg-transparent text-[#1D1D1D]'
            }`}
          >
            <span className="mr-[10px]">⬛</span> Midnight Black
          </button>
          <button
            onClick={() => setBgMode('white')}
            className={`flex items-center w-full px-[14px] py-[10px] text-[13px] text-left rounded-lg transition-all ${
              bgMode === 'white' 
                ? 'bg-[#FFFFFF] border border-[#1D1D1D] text-[#1D1D1D] shadow-[0_2px_4px_rgba(0,0,0,0.02)]' 
                : 'border border-[#E5E2DA] bg-transparent text-[#1D1D1D]'
            }`}
          >
            <span className="mr-[10px]">⬜</span> Studio White
          </button>
        </div>

        <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9B9992] mb-4">
          Active Gesture
        </h3>

        <div className="mb-10">
          <div className="inline-flex items-center px-[10px] py-[4px] bg-[#F0EDE4] rounded-[20px] text-[12px] font-medium mt-1">
            <span className="text-[#2ECC71] mr-[6px] text-[10px]">●</span> Safety Switch: Thumb Out
          </div>
          <div className="text-[12px] text-[#9B9992] mt-[8px] leading-[1.4]">
            <strong>Thumb + Index:</strong> Draw<br/>
            <strong>Open Palm:</strong> Select color palette<br/>
            <strong>Pinky Up:</strong> Undo last line
          </div>
        </div>

        <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9B9992] mb-4">
          Palette
        </h3>

        <div className="flex gap-2 mb-10">
          {COLORS.map((c, i) => (
             <div 
               key={c}
               className={`w-5 h-5 rounded-full cursor-pointer transition-all border ${colorIdx === i ? 'outline outline-2 outline-[#1D1D1D] outline-offset-[2px] border-black/5' : 'border-black/5'}`}
               style={{ backgroundColor: c }}
             />
          ))}
        </div>

        <div className="mt-auto">
          <div className="text-[11px] text-[#9B9992]">
            FPS: 60 • Latency: 12ms
          </div>
          <button 
            onClick={undoLast}
            className="mt-4 w-full py-2.5 rounded-lg border border-[#E5E2DA] text-[#1D1D1D] text-[13px] hover:bg-[#FFFFFF] transition-colors"
          >
            Undo Last
          </button>
          <button 
            onClick={clearCanvas}
            className="mt-2 w-full py-2.5 rounded-lg border border-[#E5E2DA] text-[#E74C3C] text-[13px] hover:bg-[#FFFFFF] transition-colors"
          >
            Clear Canvas
          </button>
        </div>
      </div>

      {/* Main Canvas Area */}
      <div className="flex-1 bg-[#FDFDFC] relative flex items-center justify-center overflow-hidden h-full">
        {/* Hidden video element used strictly for ML input */}
        <video 
          ref={videoRef} 
          className="hidden" 
          playsInline 
          muted 
        />
        {/* The rendered composited canvas */}
        <canvas 
          ref={outputCanvasRef} 
          className="w-full h-full object-cover"
        />

        {/* Tooltip floating UI snippet ported over */}
        <div className="absolute top-[24px] right-[24px] bg-white/90 backdrop-blur-[10px] px-[20px] py-[12px] rounded-[12px] border border-[#E5E2DA] shadow-[0_10px_30px_rgba(0,0,0,0.05)] flex items-center gap-[12px]">
          <div className="w-[10px] h-[10px] rounded-full" style={{ backgroundColor: COLORS[colorIdx] }}></div>
          <span className="text-[13px] font-semibold text-[#1D1D1D]">
            {['Emerald Green', 'Crimson Red', 'Ocean Blue', 'Amber Yellow', 'Pure White'][colorIdx]}
          </span>
          <span className="text-[#9B9992] text-[12px]">| Pen Mode</span>
        </div>
      </div>
    </div>
  );
}
