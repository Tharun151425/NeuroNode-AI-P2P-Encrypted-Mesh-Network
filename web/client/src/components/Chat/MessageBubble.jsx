import React, { useState } from 'react';
import './MessageBubble.css';
import { TransferProgress } from '../Transfer/TransferProgress';
import { ClipboardList, Download, CheckCircle, AlertTriangle, Pencil, Trash2, Eye, EyeOff, Clock } from 'lucide-react';
import { downloadFile, editMessage, deleteMessage } from '../../services/api';

export const MessageBubble = ({ message, transfers, activeIp }) => {
  const isMine = message.isMine;
  const time = new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const [showSpoiler, setShowSpoiler] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.text);
  const [showActions, setShowActions] = useState(false);

  const handleEdit = async () => {
    if (!editText.trim()) return;
    try {
      await editMessage(message.id, editText.trim());
      setIsEditing(false);
    } catch (err) {
      console.error('Edit failed:', err);
    }
  };

  const handleDelete = async () => {
    try {
      await deleteMessage(message.id);
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  const handleDownload = async (fileId, filename, downloadUrl) => {
    try {
      if (downloadUrl) {
        // Direct download via URL (Socket.IO transferred files)
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        link.parentNode.removeChild(link);
      } else {
        // Legacy API download
        const blob = await downloadFile(fileId);
        const url = window.URL.createObjectURL(new Blob([blob]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        link.parentNode.removeChild(link);
      }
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
          <div className="clipboard-content text-mono">
            {message.isSpoiler && !showSpoiler
              ? <span className="spoiler-blur" onClick={() => setShowSpoiler(true)}>Click to reveal</span>
              : (message.text || message.content)
            }
          </div>
        </div>
      );
    }

    if (message.type === 'file') {
      let fileData = {};
      try {
        // File content is stored as JSON in message.text
        if (typeof message.text === 'string') {
          fileData = JSON.parse(message.text);
        } else if (message.content) {
          fileData = typeof message.content === 'string' ? JSON.parse(message.content) : message.content;
        }
      } catch {
        fileData = {};
      }

      // Use data from parsed fileData OR from message-level fields (set by useChat)
      const fileName = fileData.filename || message.fileName || 'Unknown file';
      const fileSize = fileData.size || message.fileSize || 0;
      const downloadUrl = fileData.downloadUrl || message.downloadUrl;
      const status = fileData.status || 'completed';
      const isComplete = status === 'completed';
      const isError = status === 'error';

      const fileSizeMB = (fileSize / 1024 / 1024).toFixed(2);
      const fileSizeKB = (fileSize / 1024).toFixed(1);
      const displaySize = fileSize > 1024 * 1024 ? `${fileSizeMB} MB` : `${fileSizeKB} KB`;

      return (
        <div className="message-file">
          <div className="file-info">
            <div className="file-name truncate" title={fileName}>
              📄 {fileName}
            </div>
            <div className="file-size text-muted">
              {displaySize}
            </div>
          </div>

          {isComplete && downloadUrl && (
            <div className="file-actions">
              <span className="file-status text-success">
                <CheckCircle size={14} /> Verified
              </span>
              <button
                className="btn-download"
                onClick={() => handleDownload(message.id, fileName, downloadUrl)}
              >
                <Download size={14} /> Download
              </button>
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

    // Text message
    if (isEditing) {
      return (
        <div className="message-edit">
          <textarea
            value={editText}
            onChange={e => setEditText(e.target.value)}
            className="edit-textarea"
            autoFocus
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleEdit(); }
              if (e.key === 'Escape') setIsEditing(false);
            }}
          />
          <div className="edit-actions">
            <button onClick={handleEdit} className="btn-edit-save">Save</button>
            <button onClick={() => setIsEditing(false)} className="btn-edit-cancel">Cancel</button>
          </div>
        </div>
      );
    }

    const textContent = message.text || message.content;

    if (message.isSpoiler && !showSpoiler) {
      return (
        <div className="message-text spoiler-text" onClick={() => setShowSpoiler(true)}>
          <EyeOff size={14} /> <span className="spoiler-blur">Spoiler — click to reveal</span>
        </div>
      );
    }

    return <div className="message-text">{textContent}</div>;
  };

  return (
    <div
      className={`message-wrapper ${isMine ? 'mine' : 'theirs'}`}
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
    >
      {!isMine && message.senderName && (
        <div className="message-sender-name">{message.senderName}</div>
      )}
      <div className={`message-bubble ${message.type}`}>
        {renderContent()}
        <div className="message-meta">
          <span className="message-time">{time}</span>
          {message.edited && <span className="message-edited">(edited)</span>}
          {message.expiresAt && (
            <span className="message-expiry" title={`Expires: ${new Date(message.expiresAt).toLocaleString()}`}>
              <Clock size={10} />
            </span>
          )}
        </div>
      </div>

      {/* Actions (edit/delete) — only for own messages */}
      {isMine && showActions && !isEditing && (
        <div className="message-actions">
          <button onClick={() => { setEditText(message.text); setIsEditing(true); }} title="Edit">
            <Pencil size={12} />
          </button>
          <button onClick={handleDelete} title="Delete">
            <Trash2 size={12} />
          </button>
        </div>
      )}
    </div>
  );
};
