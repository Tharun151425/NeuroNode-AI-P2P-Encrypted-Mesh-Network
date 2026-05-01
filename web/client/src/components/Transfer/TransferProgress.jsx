import React from 'react';
import './TransferProgress.css';

export const TransferProgress = ({ transfer }) => {
  if (!transfer) return null;

  const progress = transfer.progress || 0;
  const transferredMB = ((transfer.transferred || 0) / 1024 / 1024).toFixed(2);
  const totalMB = ((transfer.total || 0) / 1024 / 1024).toFixed(2);

  return (
    <div className="transfer-progress-container">
      <div className="progress-stats">
        <span className="text-muted text-mono">{transferredMB} / {totalMB} MB</span>
        <span className="text-accent text-mono">{progress}%</span>
      </div>
      <div className="progress-bar-bg">
        <div 
          className="progress-bar-fill" 
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
};
