import React, { useState } from 'react';
import { Shield, Lock, Key, AlertTriangle } from 'lucide-react';

export const AdminLogin = ({ onAuthenticated }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!password.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password.trim() })
      });
      const data = await res.json();
      if (data.success) {
        sessionStorage.setItem('neuronode_admin_token', data.token);
        onAuthenticated();
      } else {
        setError(data.error || 'Invalid password');
      }
    } catch (err) {
      setError('Connection failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      height: '100vh', width: '100vw',
      background: 'radial-gradient(circle at 30% 40%, rgba(112,0,255,0.08), transparent 50%), radial-gradient(circle at 70% 60%, rgba(0,240,255,0.05), transparent 50%), #05050A'
    }}>
      <div style={{
        width: '100%', maxWidth: 400, padding: 40,
        background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 16, backdropFilter: 'blur(16px)',
        textAlign: 'center'
      }}>
        <div style={{ marginBottom: 24 }}>
          <Shield size={48} style={{ color: '#00F0FF', marginBottom: 12 }} />
          <h1 style={{
            fontFamily: 'var(--font-display)', fontSize: '1.5rem', fontWeight: 700,
            background: 'linear-gradient(135deg, #00F0FF, #7000FF)',
            WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
            margin: 0
          }}>NeuroNode Admin</h1>
          <p style={{ fontSize: '0.8rem', color: '#64748B', marginTop: 4 }}>
            Network Security Dashboard
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ position: 'relative', marginBottom: 16 }}>
            <Lock size={16} style={{
              position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)',
              color: '#64748B'
            }} />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Admin password or recovery hash"
              autoFocus
              style={{
                width: '100%', padding: '12px 14px 12px 40px',
                background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 8, color: '#F8FAFC', fontSize: '0.9rem',
                fontFamily: 'var(--font-body)', outline: 'none',
                transition: 'border-color 0.2s'
              }}
              onFocus={(e) => e.target.style.borderColor = 'rgba(0,240,255,0.4)'}
              onBlur={(e) => e.target.style.borderColor = 'rgba(255,255,255,0.1)'}
            />
          </div>

          {error && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 12px', marginBottom: 16,
              background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: 6, color: '#fca5a5', fontSize: '0.8rem'
            }}>
              <AlertTriangle size={14} />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%', padding: '12px',
              background: 'linear-gradient(135deg, rgba(0,240,255,0.15), rgba(112,0,255,0.15))',
              border: '1px solid rgba(0,240,255,0.3)', borderRadius: 8,
              color: '#00F0FF', fontSize: '0.9rem', fontWeight: 600,
              cursor: loading ? 'wait' : 'pointer',
              transition: 'all 0.2s', fontFamily: 'var(--font-body)'
            }}
          >
            {loading ? 'Authenticating...' : 'Access Admin Portal'}
          </button>
        </form>

        <div style={{
          marginTop: 20, display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: 6, fontSize: '0.7rem', color: '#4B5563'
        }}>
          <Key size={12} />
          <span>Forgot password? Use the recovery hash from .secrets file</span>
        </div>
      </div>
    </div>
  );
};
