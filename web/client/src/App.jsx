import React, { useState } from 'react';
import { Sidebar } from './components/Sidebar/Sidebar';
import { DeviceInfo } from './components/Header/DeviceInfo';
import { ChatWindow } from './components/Chat/ChatWindow';
import { ChatInput } from './components/Chat/ChatInput';
import { useDevices } from './hooks/useDevices';
import { useChat } from './hooks/useChat';
import { useTransfer } from './hooks/useTransfer';
import { useSocket } from './hooks/useSocket';
import './App.css';

function App() {
  const [activeIp, setActiveIp] = useState(null);

  // Initialize socket at top level
  useSocket();

  // Vercel practice: hooks handling independent logic
  const { onlineDevices, offlineDevices, isLoading: isDevicesLoading, devices } = useDevices();
  const { messages, isLoading: isChatLoading, sendMessage, sendClipboardData } = useChat(activeIp);
  const { transfers, sendSingleFile, sendBatchFiles } = useTransfer(activeIp);

  const activeDevice = devices.find(d => d.ip === activeIp);

  return (
    <div className="app-container">
      <Sidebar 
        onlineDevices={onlineDevices}
        offlineDevices={offlineDevices}
        activeIp={activeIp}
        onSelectDevice={setActiveIp}
        isLoading={isDevicesLoading}
      />
      
      <main className="main-content">
        {activeIp ? (
          <>
            <DeviceInfo device={activeDevice} />
            <ChatWindow 
              messages={messages} 
              transfers={transfers}
              activeIp={activeIp}
              isLoading={isChatLoading}
            />
            <ChatInput 
              activeIp={activeIp}
              onSendMessage={sendMessage}
              onSendClipboard={sendClipboardData}
              onSendFile={sendSingleFile}
              onSendBatchFiles={sendBatchFiles}
            />
          </>
        ) : (
          <div className="main-empty">
            {/* Handled mostly by ChatWindow empty state, but we structure it cleanly here */}
            <ChatWindow activeIp={null} />
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
