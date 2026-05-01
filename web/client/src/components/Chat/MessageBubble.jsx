import React from 'react';
import './MessageBubble.css';
import { TransferProgress } from '../Transfer/TransferProgress';
import { ClipboardList, Download, CheckCircle, AlertTriangle } from 'lucide-react';
import { downloadFile } from '../../services/api';

export const MessageBubble = ({ message, transfers, activeIp }) => {
  const isMine = message.isMine || message.senderIp === activeIp;
  const time = new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const handleDownload = async (fileId, filename) => {
    try {
      const blob = await downloadFile(fileId);
      const url = window.URL.createObjectURL(new Blob([blob]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
    } catch (err) {
      console.error('Download failed:', err);
    }
  };

  const renderContent = () => {
    if (message.type === 'clipboard') {
      return (
        <div className="message-clipboard">
          <div className="clipboard-header">
            <ClipboardList size={16} />
            <span>Clipboard Sync</span>
          </div>
          <div className="clipboard-content text-mono">{message.text || message.content}</div>
        </div>
      );
    }

    if (message.type === 'file') {
      const fileData = typeof message.content === 'string' ? JSON.parse(message.content) : message.content;
      const transferId = message.id; // Or however backend maps it. If backend creates a new ID, we might need a map.
      const activeTransfer = transfers[transferId] || fileData; // Fallback to initial data
      
      const isComplete = activeTransfer.status === 'completed';
      const isError = activeTransfer.status === 'error';

      return (
        <div className="message-file">
          <div className="file-info">
            <div className="file-name truncate" title={activeTransfer.filename || activeTransfer.name}>
              {activeTransfer.filename || activeTransfer.name}
            </div>
            <div className="file-size text-muted">
              {((activeTransfer.size || activeTransfer.total || 0) / 1024 / 1024).toFixed(2)} MB
            </div>
          </div>
          
          {(!isComplete && !isError) && (
            <TransferProgress transfer={activeTransfer} />
          )}

          {isComplete && (
            <div className="file-actions">
              <span className="file-status text-success">
                <CheckCircle size={14} /> Verified
              </span>
              {!isMine && (
                <button 
                  className="btn-download" 
                  onClick={() => handleDownload(transferId, activeTransfer.filename || activeTransfer.name)}
                >
                  <Download size={14} /> Download
                </button>
              )}
            </div>
          )}

          {isError && (
            <div className="file-actions">
              <span className="file-status text-danger">
                <AlertTriangle size={14} /> Transfer Failed
              </span>
            </div>
          )}
        </div>
      );
    }

    // Default: text message
    return <div className="message-text">{message.text || message.content}</div>;
  };

  return (
    <div className={`message-wrapper ${isMine ? 'mine' : 'theirs'}`}>
      <div className={`message-bubble ${message.type}`}>
        {renderContent()}
        <div className="message-time">{time}</div>
      </div>
    </div>
  );
};
