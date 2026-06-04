import { useState, useEffect, useCallback } from 'react';
import { getAnomalyScores, getAnomalyStatus, getBlastRadius } from '../services/api';
import { useSocket } from './useSocket';

export const useAnomaly = () => {
  const [scores, setScores] = useState([]);
  const [mlOnline, setMlOnline] = useState(false);
  const [detectionMode, setDetectionMode] = useState('rule_based');
  const [quarantineAlerts, setQuarantineAlerts] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [threatReports, setThreatReports] = useState([]); // xAI threat reports
  const [atRiskIps, setAtRiskIps] = useState(new Set()); // Blast radius IPs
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
    const interval = setInterval(fetchStatus, 60000);
    return () => clearInterval(interval);
  }, []);

  // Socket events
  useEffect(() => {
    if (!socket) return;

    const handleAnomalyStatus = (data) => {
      if (data && typeof data.mlOnline === 'boolean') {
        setMlOnline(data.mlOnline);
        setDetectionMode(data.detectionMode || (data.mlOnline ? 'neural_network' : 'rule_based'));
      }
    };

    const handleScores = (data) => {
      if (Array.isArray(data)) {
        setScores(data);
      }
    };

    const handleQuarantineAlert = async (alert) => {
      setQuarantineAlerts(prev => {
        // Don't duplicate
        if (prev.some(a => a.ip === alert.ip)) return prev.map(a => a.ip === alert.ip ? alert : a);
        return [...prev, alert];
      });

      // Fetch blast radius for quarantined IP
      if (alert.ip) {
        try {
          const result = await getBlastRadius(alert.ip);
          if (result.atRiskIps && result.atRiskIps.length > 0) {
            setAtRiskIps(prev => {
              const next = new Set(prev);
              result.atRiskIps.forEach(ip => next.add(ip));
              return next;
            });
          }
        } catch (e) {
          console.error('Failed to fetch blast radius:', e);
        }
      }
      // NO auto-dismiss — stays until admin resets
    };

    const handleQuarantineLifted = ({ ip }) => {
      setQuarantineAlerts(prev => prev.filter(a => a.ip !== ip));
      setAtRiskIps(prev => {
        const next = new Set(prev);
        next.delete(ip);
        return next;
      });
    };

    const handleWarning = (warning) => {
      setWarnings(prev => {
        const exists = prev.find(w => w.ip === warning.ip);
        if (exists) return prev.map(w => w.ip === warning.ip ? warning : w);
        return [...prev, warning];
      });
    };

    const handleThreatReport = (report) => {
      setThreatReports(prev => {
        const exists = prev.find(r => r.ip === report.ip);
        if (exists) return prev.map(r => r.ip === report.ip ? report : r);
        return [...prev, report];
      });
    };

    const handleEnforcementReset = () => {
      setScores([]);
      setQuarantineAlerts([]);
      setWarnings([]);
      setThreatReports([]);
      setAtRiskIps(new Set());
    };

    socket.on('anomaly:status', handleAnomalyStatus);
    socket.on('anomaly:scores', handleScores);
    socket.on('quarantine:alert', handleQuarantineAlert);
    socket.on('quarantine:lifted', handleQuarantineLifted);
    socket.on('anomaly:warning', handleWarning);
    socket.on('anomaly:threat_report', handleThreatReport);
    socket.on('enforcement:reset', handleEnforcementReset);

    return () => {
      socket.off('anomaly:status', handleAnomalyStatus);
      socket.off('anomaly:scores', handleScores);
      socket.off('quarantine:alert', handleQuarantineAlert);
      socket.off('quarantine:lifted', handleQuarantineLifted);
      socket.off('anomaly:warning', handleWarning);
      socket.off('anomaly:threat_report', handleThreatReport);
      socket.off('enforcement:reset', handleEnforcementReset);
    };
  }, [socket]);

  const getScoreForIp = useCallback((ip) => {
    const entry = scores.find(s => s.ip === ip);
    return entry ? entry.score : 0;
  }, [scores]);

  const isQuarantined = useCallback((ip) => {
    return quarantineAlerts.some(a => a.ip === ip);
  }, [quarantineAlerts]);

  const isAtRisk = useCallback((ip) => {
    return atRiskIps.has(ip);
  }, [atRiskIps]);

  const getReportForIp = useCallback((ip) => {
    const report = threatReports.find(r => r.ip === ip);
    return report || null;
  }, [threatReports]);

  const dismissAlert = useCallback((timestamp) => {
    setQuarantineAlerts(prev => prev.filter(a => a.timestamp !== timestamp));
  }, []);

  return {
    scores,
    mlOnline,
    detectionMode,
    quarantineAlerts,
    warnings,
    threatReports,
    atRiskIps,
    getScoreForIp,
    isQuarantined,
    isAtRisk,
    getReportForIp,
    dismissAlert
  };
};
