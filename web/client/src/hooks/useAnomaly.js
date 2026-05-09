import { useState, useEffect, useCallback } from 'react';
import { getAnomalyScores, getAnomalyStatus } from '../services/api';
import { useSocket } from './useSocket';

export const useAnomaly = () => {
  const [scores, setScores] = useState([]);
  const [mlOnline, setMlOnline] = useState(false);
  const [detectionMode, setDetectionMode] = useState('rule_based');
  const [quarantineAlerts, setQuarantineAlerts] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const { socket } = useSocket();

  // Fetch status on mount
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const status = await getAnomalyStatus();
        setMlOnline(status.mlOnline);
        setDetectionMode(status.detectionMode);
      } catch (err) {
        console.error('Failed to get anomaly status:', err);
      }
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 30000);
    return () => clearInterval(interval);
  }, []);

  // Socket events
  useEffect(() => {
    if (!socket) return;

    const handleScores = (data) => {
      if (Array.isArray(data)) {
        setScores(data);
      }
    };

    const handleQuarantineAlert = (alert) => {
      setQuarantineAlerts(prev => [...prev, alert]);
      // Auto-dismiss after 30 seconds
      setTimeout(() => {
        setQuarantineAlerts(prev => prev.filter(a => a.timestamp !== alert.timestamp));
      }, 30000);
    };

    const handleQuarantineLifted = ({ ip }) => {
      setQuarantineAlerts(prev => prev.filter(a => a.ip !== ip));
    };

    const handleWarning = (warning) => {
      setWarnings(prev => {
        const exists = prev.find(w => w.ip === warning.ip);
        if (exists) return prev.map(w => w.ip === warning.ip ? warning : w);
        return [...prev, warning];
      });
    };

    socket.on('anomaly:scores', handleScores);
    socket.on('quarantine:alert', handleQuarantineAlert);
    socket.on('quarantine:lifted', handleQuarantineLifted);
    socket.on('anomaly:warning', handleWarning);

    return () => {
      socket.off('anomaly:scores', handleScores);
      socket.off('quarantine:alert', handleQuarantineAlert);
      socket.off('quarantine:lifted', handleQuarantineLifted);
      socket.off('anomaly:warning', handleWarning);
    };
  }, [socket]);

  const getScoreForIp = useCallback((ip) => {
    const entry = scores.find(s => s.ip === ip);
    return entry ? entry.score : 0;
  }, [scores]);

  const isQuarantined = useCallback((ip) => {
    return quarantineAlerts.some(a => a.ip === ip);
  }, [quarantineAlerts]);

  const dismissAlert = useCallback((timestamp) => {
    setQuarantineAlerts(prev => prev.filter(a => a.timestamp !== timestamp));
  }, []);

  return {
    scores,
    mlOnline,
    detectionMode,
    quarantineAlerts,
    warnings,
    getScoreForIp,
    isQuarantined,
    dismissAlert
  };
};
