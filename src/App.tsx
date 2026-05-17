import { useState } from 'react';
import LiveCameraView from './components/LiveCameraView';
import PythonView from './components/PythonView';
import { Code, Video } from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState<'live'|'python'>('live');

  return (
    <div className="min-h-screen h-screen bg-[#F9F8F6] text-[#1D1D1D] font-['Helvetica_Neue',Arial,sans-serif] selection:bg-[#1D1D1D]/10 overflow-hidden flex flex-col">
      <div className="w-full h-full mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-8 flex flex-col">
        
        {/* Header / Navigation App Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-8 gap-4 shrink-0">
          <div>
            <h1 className="text-[18px] font-semibold tracking-[-0.01em] flex items-center gap-[10px] text-[#1D1D1D]">
              <div className="w-3 h-3 rounded-[2px] bg-[#1D1D1D]"></div>
              Gestura AI
            </h1>
            <p className="text-[#9B9992] mt-[10px] text-[13px]">
              Real-time hardware tracking with an elegant, modern interface.
            </p>
          </div>
          
          <div className="flex bg-[#F0EDE4] p-1 rounded-xl shadow-inner shrink-0 self-start sm:self-auto">
            <button
              onClick={() => setActiveTab('live')}
               className={`flex items-center gap-2 px-[14px] py-[8px] text-[13px] transition-all duration-200 rounded-lg ${
                activeTab === 'live' 
                  ? 'bg-white font-medium text-[#1D1D1D] shadow-[0_2px_4px_rgba(0,0,0,0.02)] border border-[#1D1D1D]' 
                  : 'text-[#9B9992] hover:text-[#1D1D1D] border border-transparent'
              }`}
            >
              <Video className="w-4 h-4" /> Live Web App
            </button>
            <button
              onClick={() => setActiveTab('python')}
               className={`flex items-center gap-2 px-[14px] py-[8px] text-[13px] transition-all duration-200 rounded-lg ${
                activeTab === 'python' 
                ? 'bg-white font-medium text-[#1D1D1D] shadow-[0_2px_4px_rgba(0,0,0,0.02)] border border-[#1D1D1D]' 
                : 'text-[#9B9992] hover:text-[#1D1D1D] border border-transparent'
              }`}
            >
              <Code className="w-4 h-4" /> Python Core
            </button>
          </div>
        </div>

        {/* Dynamic Window Container */}
        <div className="flex-1 bg-[#FDFDFC] border border-[#E5E2DA] rounded-[16px] shadow-[0_4px_24px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col min-h-0 relative">
           {activeTab === 'live' ? <LiveCameraView /> : <PythonView />}
        </div>

      </div>
    </div>
  );
}
