import { useState, useEffect, useCallback } from 'react';
import { useSocket } from './useSocket';

/**
 * useEnforcement — Tracks the current user's enforcement tier.
 * 
 * Tier 1: BLACKLISTED (kicked)
 * Tier 2: QUARANTINED (chat locked)
 * Tier 3: SLOW CHAT (rate limited)
 * Tier 4: WARNING (contacts compromised)
 */
export const useEnforcement = () => {
  const [tier, setTier] = useState(null);
  const [blacklisted, setBlacklisted] = useState(false);
  const [isQuarantined, setIsQuarantined] = useState(false);
  const [slowChatUntil, setSlowChatUntil] = useState(null);
  const [quarantineUntil, setQuarantineUntil] = useState(null);
  const [threatSummary, setThreatSummary] = useState('');
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [affectedContacts, setAffectedContacts] = useState([]);
  const [showPopup, setShowPopup] = useState(false);
  const [allEnforcements, setAllEnforcements] = useState({}); // Map<ip, enforcementData>
  const { socket } = useSocket();

  const myIp = localStorage.getItem('neuronode_virtualIp') || '';

  // Fetch enforcement status on mount
  useEffect(() => {
    if (!myIp) return;
    const fetchStatus = async () => {
      try {
        const res = await fetch(`/api/enforcement/status?virtualIp=${encodeURIComponent(myIp)}`);
        const data = await res.json();
        if (data.tier) {
          setTier(data.tier);
          setBlacklisted(data.blacklisted || false);
          setIsQuarantined(data.isQuarantined || false);
          setSlowChatUntil(data.slowChatUntil);
          setQuarantineUntil(data.quarantineUntil);
          setThreatSummary(data.threatSummary || '');
          setShowPopup(true);
        }
      } catch (e) { /* best effort */ }
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 15000);
    return () => clearInterval(interval);
  }, [myIp]);

  // Socket events for real-time enforcement updates
  useEffect(() => {
    if (!socket) return;

    const handleBlacklisted = (data) => {
      setAllEnforcements(prev => ({ ...prev, [data.ip]: { ...data, tier: 1 } }));
      if (data.ip === myIp) {
        setTier(1);
        setBlacklisted(true);
        setThreatSummary(data.threatReport || 'You have been blacklisted.');
        setShowPopup(true);
      }
    };

    const handleQuarantined = (data) => {
      setAllEnforcements(prev => ({ ...prev, [data.ip]: { ...data, tier: 2 } }));
      if (data.ip === myIp) {
        setTier(2);
        setIsQuarantined(true);
        setQuarantineUntil(data.quarantineUntil);
        setThreatSummary(data.threatReport || 'Your account has been quarantined.');
        setShowPopup(true);
      }
    };

    const handleSlowChat = (data) => {
      setAllEnforcements(prev => ({ ...prev, [data.ip]: { ...data, tier: 3 } }));
      if (data.ip === myIp) {
        setTier(3);
        setSlowChatUntil(data.slowChatUntil);
        setThreatSummary(data.threatReport || 'You are in slow chat mode.');
        setShowPopup(true);
      }
    };

    const handleWarning = (data) => {
      setAllEnforcements(prev => ({ ...prev, [data.ip]: { ...data, tier: 4 } }));
      if (data.ip === myIp) {
        setTier(4);
        setAffectedContacts(data.affectedContacts || []);
        setThreatSummary('Some of your contacts were recently compromised. Chat with them is restricted.');
        setShowPopup(true);
      }
    };

    const handleReset = () => {
      setTier(null);
      setBlacklisted(false);
      setIsQuarantined(false);
      setSlowChatUntil(null);
      setQuarantineUntil(null);
      setThreatSummary('');
      setShowPopup(false);
      setAllEnforcements({});
    };

    const handleResetSingle = ({ ip }) => {
      setAllEnforcements(prev => {
        const next = { ...prev };
        delete next[ip];
        return next;
      });
      if (ip === myIp) handleReset();
    };

    socket.on('enforcement:blacklisted', handleBlacklisted);
    socket.on('enforcement:quarantined', handleQuarantined);
    socket.on('enforcement:slow_chat', handleSlowChat);
    socket.on('enforcement:warning', handleWarning);
    socket.on('enforcement:reset', handleReset);
    socket.on('enforcement:reset_single', handleResetSingle);

    return () => {
      socket.off('enforcement:blacklisted', handleBlacklisted);
      socket.off('enforcement:quarantined', handleQuarantined);
      socket.off('enforcement:slow_chat', handleSlowChat);
      socket.off('enforcement:warning', handleWarning);
      socket.off('enforcement:reset', handleReset);
      socket.off('enforcement:reset_single', handleResetSingle);
    };
  }, [socket, myIp]);

  // Cooldown timer for slow chat
  useEffect(() => {
    if (!socket) return;
    const handleChatError = (data) => {
      if (data.enforcement === 'slow_chat' && data.cooldownRemaining) {
        setCooldownRemaining(data.cooldownRemaining);
      }
    };
    socket.on('chat:error', handleChatError);
    return () => socket.off('chat:error', handleChatError);
  }, [socket]);

  // Countdown timer
  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setCooldownRemaining(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  const dismissPopup = useCallback(() => setShowPopup(false), []);

  const getEnforcementForIp = useCallback((ip) => {
    return allEnforcements[ip] || null;
  }, [allEnforcements]);

  return {
    tier,
    blacklisted,
    isQuarantined,
    slowChatUntil,
    quarantineUntil,
    threatSummary,
    cooldownRemaining,
    affectedContacts,
    showPopup,
    dismissPopup,
    allEnforcements,
    getEnforcementForIp
  };
};
