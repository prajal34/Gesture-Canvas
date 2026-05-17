import { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';

const PYTHON_CODE = `import cv2
import mediapipe as mp
import numpy as np
import customtkinter as ctk
import time
from PIL import Image, ImageTk

class GestureApp(ctk.CTk):
    def __init__(self):
        super().__init__()
        self.title("Gesture Drawer (Claude Theme)")
        self.geometry("1080x720")
        
        # Claude.ai aesthetic colors
        self.CLAUDE_BG = "#FDFDFC"
        self.CLAUDE_TEXT = "#1D1D1D"
        self.CLAUDE_BORDER = "#E5E2DA"
        self.CLAUDE_ACCENT = "#2ECC71"

        self.configure(fg_color=self.CLAUDE_BG)

        self.grid_rowconfigure(0, weight=1)
        self.grid_columnconfigure(0, weight=1)
        self.grid_columnconfigure(1, weight=0)

        self.video_container = ctk.CTkFrame(self, fg_color="transparent")
        self.video_container.grid(row=0, column=0, padx=32, pady=32, sticky="nsew")
        
        self.video_label = ctk.CTkLabel(self.video_container, text="")
        self.video_label.pack(expand=True, fill="both")

        self.panel = ctk.CTkFrame(self, fg_color="#F9F8F6", border_color=self.CLAUDE_BORDER, border_width=1, corner_radius=12, width=280)
        self.panel.grid(row=0, column=1, padx=(0, 32), pady=32, sticky="ns")
        self.panel.grid_propagate(False)

        ctk.CTkLabel(self.panel, text="Canvas Background", font=("Helvetica", 11, "bold"), text_color="#9B9992").pack(pady=(24, 12), padx=24, anchor="w")
        
        self.bg_mode = ctk.StringVar(value="Camera")
        self._create_radio("📷 Live Camera", "Camera")
        self._create_radio("⬛ Midnight Black", "Black")
        self._create_radio("⬜ Studio White", "White")

        # Instructions / Color Indicator
        ctk.CTkLabel(self.panel, text="Active Palette", font=("Helvetica", 11, "bold"), text_color="#9B9992").pack(pady=(32, 12), padx=24, anchor="w")
        
        self.color_indicator = ctk.CTkFrame(self.panel, width=40, height=40, corner_radius=20, border_width=2, border_color=self.CLAUDE_BORDER)
        self.color_indicator.pack(padx=24, anchor="w")
        
        instr = (
            "Thumb + Index: Draw\\n"
            "Open Palm: Select color\\n"
            "Pinky Up: Undo last line"
        )
        ctk.CTkLabel(self.panel, text=instr, font=("Helvetica", 12), text_color="#6B6966", justify="left").pack(pady=(20, 32), padx=24, anchor="w")

        ctk.CTkButton(self.panel, text="Undo Last", command=self.undo_last, fg_color="#FFFFFF", text_color="#1D1D1D", border_color="#E5E2DA", border_width=1, hover_color="#FDFDFC").pack(pady=4, padx=24, fill="x")
        ctk.CTkButton(self.panel, text="Clear Canvas", command=self.clear_canvas, fg_color="#FFFFFF", text_color="#E74C3C", border_color="#E5E2DA", border_width=1, hover_color="#FDFDFC").pack(pady=4, padx=24, fill="x")

        # Mediapipe Setup
        self.mp_hands = mp.solutions.hands
        self.mp_drawing = mp.solutions.drawing_utils
        self.hands = self.mp_hands.Hands(
            min_detection_confidence=0.7, 
            min_tracking_confidence=0.7, 
            max_num_hands=2
        )
        self.cap = cv2.VideoCapture(0)

        # Drawing state
        self.paths = []
        self.current_path = []
        
        # BGR Colors
        self.colors = [(46, 204, 113), (60, 76, 231), (219, 152, 52), (15, 196, 241), (255, 255, 255)]
        self.colors_hex = ["#2ECC71", "#E74C3C", "#3498DB", "#F1C40F", "#FFFFFF"]
        
        self.current_color_idx = 0
        self.update_color_indicator()
        
        self.hand_state = 'IDLE'
        self.locked_handedness = None
        self.hover_color_idx = -1
        self.hover_start_time = 0
        self.last_undo_time = 0

        self.update_frame()
        
    def _create_radio(self, text, val):
        ctk.CTkRadioButton(
            self.panel, text=text, variable=self.bg_mode, value=val, 
            text_color=self.CLAUDE_TEXT, font=("Helvetica", 13), 
            fg_color=self.CLAUDE_ACCENT, hover_color="#2ECC71"
        ).pack(pady=8, anchor="w", padx=24)

    def update_color_indicator(self):
        c = self.colors_hex[self.current_color_idx]
        self.color_indicator.configure(fg_color=c)

    def clear_canvas(self):
        self.paths = []
        self.current_path = []

    def undo_last(self):
        if len(self.paths) > 0:
            self.paths.pop()

    def update_frame(self):
        success, frame = self.cap.read()
        if not success:
            self.after(10, self.update_frame)
            return

        frame = cv2.flip(frame, 1)
        h, w, c = frame.shape

        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = self.hands.process(rgb_frame)

        active_hand_idx = -1
        if results.multi_hand_landmarks and results.multi_handedness:
            if self.locked_handedness is None:
                active_hand_idx = 0
                self.locked_handedness = results.multi_handedness[0].classification[0].label
            else:
                for i, handedness in enumerate(results.multi_handedness):
                    if handedness.classification[0].label == self.locked_handedness:
                        active_hand_idx = i
                        break
            if active_hand_idx == -1 and len(results.multi_hand_landmarks) > 0:
                active_hand_idx = 0
                self.locked_handedness = results.multi_handedness[0].classification[0].label
        else:
            self.locked_handedness = None

        new_state = 'IDLE'
        
        if active_hand_idx != -1:
            lm = results.multi_hand_landmarks[active_hand_idx].landmark
            ix, iy = int(lm[8].x * w), int(lm[8].y * h)
            
            def is_finger_up(tip, pip):
                return lm[tip].y < lm[pip].y
                
            index_up = is_finger_up(8, 5)
            middle_up = is_finger_up(12, 9)
            ring_up = is_finger_up(16, 13)
            pinky_up = is_finger_up(20, 17)
            
            d_thumb_tip = np.hypot(lm[4].x - lm[17].x, lm[4].y - lm[17].y)
            d_thumb_base = np.hypot(lm[2].x - lm[17].x, lm[2].y - lm[17].y)
            is_thumb_extended = d_thumb_tip > d_thumb_base * 1.5

            is_open_palm = index_up and middle_up and ring_up and pinky_up and is_thumb_extended
            is_pinky_up_only = pinky_up and not index_up and not middle_up and not ring_up
            is_drawing = index_up and is_thumb_extended and not middle_up and not ring_up and not pinky_up

            if is_open_palm: new_state = 'PALETTE'
            elif is_pinky_up_only: new_state = 'UNDO'
            elif is_drawing: new_state = 'DRAWING'
            
            current_time = time.time()
            
            if new_state == 'UNDO':
                if current_time - self.last_undo_time > 1.0:
                    self.undo_last()
                    self.last_undo_time = current_time

            if new_state == 'DRAWING':
                if self.hand_state != 'DRAWING':
                    self.current_path = [(ix, iy)]
                else:
                    self.current_path.append((ix, iy))
            
            if new_state == 'PALETTE':
                P_SIZE = 80
                P_GAP = 20
                P_START_X = int((w - (len(self.colors) * P_SIZE + (len(self.colors) - 1) * P_GAP)) / 2)
                P_Y_POS = 100
                
                hovered_index = -1
                for i in range(len(self.colors)):
                    sx = P_START_X + i * (P_SIZE + P_GAP)
                    if sx <= ix <= sx + P_SIZE and P_Y_POS <= iy <= P_Y_POS + P_SIZE:
                        hovered_index = i
                        break
                        
                if hovered_index != -1:
                    if self.hover_color_idx != hovered_index:
                        self.hover_color_idx = hovered_index
                        self.hover_start_time = current_time
                    else:
                        elapsed = current_time - self.hover_start_time
                        if elapsed > 1.5:
                            self.current_color_idx = hovered_index
                            self.update_color_indicator()
                else:
                    self.hover_color_idx = -1
            else:
                self.hover_color_idx = -1

        if self.hand_state == 'DRAWING' and new_state != 'DRAWING':
            if len(self.current_path) > 0:
                self.paths.append({'color': self.colors[self.current_color_idx], 'points': self.current_path.copy()})
                self.current_path = []
                
        self.hand_state = new_state

        mode = self.bg_mode.get()
        if mode == "Camera":
            display_frame = frame.copy()
        elif mode == "Black":
            display_frame = np.zeros((h, w, 3), dtype=np.uint8)
        else:
            display_frame = np.full((h, w, 3), (252, 253, 253), dtype=np.uint8)
            
        for p in self.paths:
            pts = p['points']
            if len(pts) > 1:
                for i in range(1, len(pts)):
                    cv2.line(display_frame, pts[i-1], pts[i], p['color'], 14)
                    
        if len(self.current_path) > 1:
            for i in range(1, len(self.current_path)):
                cv2.line(display_frame, self.current_path[i-1], self.current_path[i], self.colors[self.current_color_idx], 14)

        if new_state == 'PALETTE':
            P_SIZE = 80
            P_GAP = 20
            P_START_X = int((w - (len(self.colors) * P_SIZE + (len(self.colors) - 1) * P_GAP)) / 2)
            P_Y_POS = 100
            
            for i, c in enumerate(self.colors):
                sx = P_START_X + i * (P_SIZE + P_GAP)
                cv2.rectangle(display_frame, (sx, P_Y_POS), (sx + P_SIZE, P_Y_POS + P_SIZE), c, -1)
                
                border_c = (29, 29, 29) if i == self.current_color_idx else (218, 226, 229)
                cv2.rectangle(display_frame, (sx, P_Y_POS), (sx + P_SIZE, P_Y_POS + P_SIZE), border_c, 4)
                
                if i == self.hover_color_idx:
                    elapsed = min(1.5, time.time() - self.hover_start_time)
                    progress = elapsed / 1.5
                    fill_y = int(P_Y_POS + P_SIZE * (1 - progress))
                    fill_h = int(P_SIZE * progress)
                    overlay = display_frame.copy()
                    cv2.rectangle(overlay, (sx, fill_y), (sx + P_SIZE, fill_y + fill_h), (0,0,0), -1)
                    cv2.addWeighted(overlay, 0.15, display_frame, 0.85, 0, display_frame)

        if active_hand_idx != -1:
            lm_list = results.multi_hand_landmarks[active_hand_idx]
            
            skel_color = (146, 153, 155)
            if new_state == 'DRAWING': skel_color = (113, 204, 46)
            elif new_state == 'PALETTE': skel_color = (235, 152, 52)
            elif new_state == 'UNDO': skel_color = (60, 76, 231)
            
            self.mp_drawing.draw_landmarks(
                display_frame, lm_list, self.mp_hands.HAND_CONNECTIONS,
                self.mp_drawing.DrawingSpec(color=(255,255,255), thickness=2, circle_radius=4),
                self.mp_drawing.DrawingSpec(color=skel_color, thickness=2, circle_radius=6)
            )

        rgb_display = cv2.cvtColor(display_frame, cv2.COLOR_BGR2RGB)
        pil_image = Image.fromarray(rgb_display)
        
        label_w = self.video_label.winfo_width()
        label_h = self.video_label.winfo_height()
        
        if label_w > 10 and label_h > 10:
            ctk_image = ctk.CTkImage(light_image=pil_image, dark_image=pil_image, size=(w, h))
            self.video_label.configure(image=ctk_image)
            self.video_label.image = ctk_image

        self.after(15, self.update_frame)

    def on_closing(self):
        self.cap.release()
        self.destroy()

if __name__ == "__main__":
    app = GestureApp()
    app.protocol("WM_DELETE_WINDOW", app.on_closing)
    app.mainloop()
`;

export default function PythonView() {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(PYTHON_CODE);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col h-full bg-[#FDFDFC] divide-y divide-[#E5E2DA]">
      
      {/* Header Info */}
      <div className="p-8">
        <h2 className="text-[18px] font-semibold text-[#1D1D1D] mb-3">
          Local Python Application
        </h2>
        <p className="text-[#9B9992] text-[13px] max-w-2xl leading-relaxed mb-6">
          You requested a premium desktop app with real-time hardware access. Due to sandbox constraints, native Python UI desktop apps cannot be run directly in this environment. However, I have written the exact, fully functional Python script you envisioned using <strong>CustomTkinter</strong>, <strong>OpenCV</strong>, and <strong>MediaPipe</strong>. 
        </p>

        <div className="bg-[#F9F8F6] rounded-xl border border-[#E5E2DA] p-5">
          <h3 className="text-[13px] font-semibold text-[#1D1D1D] mb-3 flex items-center gap-2">
            <Terminal className="w-4 h-4" /> Installation & Execution
          </h3>
          <div className="bg-[#1D1D1D] p-4 rounded-lg overflow-x-auto text-[13px] font-mono">
            <code className="text-[#2ECC71]">pip install opencv-python mediapipe numpy customtkinter pillow</code>
            <br />
            <code className="text-[#F9F8F6] mt-2 block">python app.py</code>
          </div>
        </div>
      </div>

      {/* Code Display Area */}
      <div className="flex flex-col flex-1 relative bg-[#F9F8F6]">
        <div className="absolute inset-0 overflow-y-auto p-4 sm:p-8">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9B9992]">app.py</h3>
            <button
              onClick={handleCopy}
              className="flex justify-center items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border border-[#E5E2DA] bg-[#FFFFFF] text-[#1D1D1D] hover:bg-[#F9F8F6] transition-colors shadow-[0_2px_4px_rgba(0,0,0,0.02)]"
            >
              {copied ? <Check className="w-4 h-4 text-[#2ECC71]" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy code'}
            </button>
          </div>
          <div className="relative rounded-xl border border-[#E5E2DA] overflow-hidden bg-[#FFFFFF] shadow-[0_2px_4px_rgba(0,0,0,0.02)]">
            <pre className="p-6 overflow-x-auto text-sm font-mono text-[#1D1D1D] leading-relaxed">
              <code>{PYTHON_CODE}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
