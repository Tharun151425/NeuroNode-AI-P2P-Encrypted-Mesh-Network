import React, { useRef, useEffect, useState } from 'react';
import * as d3 from 'd3';
import { useAnomaly } from '../../hooks/useAnomaly';
import { useDevices } from '../../hooks/useDevices';
import { getNetworkEdges } from '../../services/api';
import { Brain, Shield, AlertTriangle, Wifi, Zap } from 'lucide-react';
import './NetworkGraph.css';

export const NetworkGraph = () => {
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const { devices, onlineDevices } = useDevices();
  const { scores, mlOnline, detectionMode, quarantineAlerts, atRiskIps, getReportForIp } = useAnomaly();
  const [selectedNode, setSelectedNode] = useState(null);
  const [communicationEdges, setCommunicationEdges] = useState([]);

  // Fetch real communication edges
  useEffect(() => {
    const fetchEdges = async () => {
      try {
        const edges = await getNetworkEdges();
        setCommunicationEdges(edges);
      } catch (err) {
        console.error('Failed to fetch network edges:', err);
      }
    };
    fetchEdges();
    const interval = setInterval(fetchEdges, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;

    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    d3.select(svgRef.current).selectAll('*').remove();

    const svg = d3.select(svgRef.current)
      .attr('width', width)
      .attr('height', height);

    const defs = svg.append('defs');

    // Glow filter
    const filter = defs.append('filter').attr('id', 'glow');
    filter.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur');
    const merge = filter.append('feMerge');
    merge.append('feMergeNode').attr('in', 'coloredBlur');
    merge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Pulse filter for quarantined nodes
    const pulseFilter = defs.append('filter').attr('id', 'pulseGlow');
    pulseFilter.append('feGaussianBlur').attr('stdDeviation', '8').attr('result', 'coloredBlur');
    const pulseMerge = pulseFilter.append('feMerge');
    pulseMerge.append('feMergeNode').attr('in', 'coloredBlur');
    pulseMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Build nodes from devices
    const allDevices = Array.isArray(devices) ? devices : [];
    const nodes = allDevices.map(d => {
      const score = scores.find(s => s.ip === d.ip);
      const isQuarantined = quarantineAlerts.some(a => a.ip === d.ip);
      const nodeAtRisk = atRiskIps instanceof Set ? atRiskIps.has(d.ip) : false;
      const isOnline = d.status === 'online' || d.connected;

      return {
        id: d.ip,
        name: d.displayName || d.hostname || d.ip,
        ip: d.ip,
        isSelf: d.isSelf,
        isServer: d.isServer || false,
        isOnline,
        isQuarantined,
        isAtRisk: nodeAtRisk,
        anomalyScore: score ? score.score : 0,
        anomalyType: score ? score.type : null
      };
    });

    if (nodes.length === 0) return;

    const nodeIps = new Set(nodes.map(n => n.id));
    const links = communicationEdges
      .filter(e => nodeIps.has(e.source) && nodeIps.has(e.target))
      .map(e => ({
        source: e.source,
        target: e.target,
        value: e.weight || 1,
        edgeType: e.type || 'communication'
      }));
    const maxWeight = Math.max(1, ...links.map(l => l.value));

    // Check if any quarantined IPs are in the links
    const quarantinedIps = new Set(quarantineAlerts.map(a => a.ip));

    // Force simulation
    const simulation = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id(d => d.id).distance(120))
      .force('charge', d3.forceManyBody().strength(-300))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide().radius(40));

    // Draw links — color edges touching quarantined nodes RED
    const link = svg.append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('class', d => {
        const srcQ = quarantinedIps.has(typeof d.source === 'object' ? d.source.id : d.source);
        const tgtQ = quarantinedIps.has(typeof d.target === 'object' ? d.target.id : d.target);
        if (srcQ || tgtQ) return 'graph-link danger-link';
        if (d.edgeType === 'hub') return 'graph-link hub-link';
        return 'graph-link comm-link';
      })
      .attr('stroke-width', d => {
        const srcQ = quarantinedIps.has(typeof d.source === 'object' ? d.source.id : d.source);
        const tgtQ = quarantinedIps.has(typeof d.target === 'object' ? d.target.id : d.source);
        if (srcQ || tgtQ) return 2.5;
        return d.edgeType === 'hub' ? 1.5 : 1 + (d.value / maxWeight) * 3;
      })
      .attr('stroke', d => {
        const srcQ = quarantinedIps.has(typeof d.source === 'object' ? d.source.id : d.source);
        const tgtQ = quarantinedIps.has(typeof d.target === 'object' ? d.target.id : d.target);
        if (srcQ || tgtQ) return 'rgba(239,68,68,0.7)';
        if (d.edgeType === 'hub') return 'rgba(0,240,255,0.25)';
        return 'rgba(0,240,255,0.5)';
      })
      .attr('stroke-dasharray', d => d.edgeType === 'hub' ? '6,4' : 'none');

    // Draw nodes
    const node = svg.append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('class', 'graph-node')
      .call(d3.drag()
        .on('start', (event, d) => {
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x; d.fy = d.y;
        })
        .on('drag', (event, d) => {
          d.fx = event.x; d.fy = event.y;
        })
        .on('end', (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null; d.fy = null;
        }))
      .on('click', (event, d) => {
        setSelectedNode(d);
      });

    // Node outer ring
    node.append('circle')
      .attr('r', d => d.isServer ? 28 : d.isQuarantined ? 26 : d.isAtRisk ? 26 : 24)
      .attr('fill', 'none')
      .attr('stroke', d => getNodeColor(d))
      .attr('stroke-width', d => d.isQuarantined ? 3 : d.isAtRisk ? 2.5 : 2)
      .attr('opacity', d => d.isQuarantined ? 0.8 : 0.4)
      .attr('filter', d => d.isQuarantined ? 'url(#pulseGlow)' : 'url(#glow)');

    // Node shape
    node.each(function(d) {
      const el = d3.select(this);
      if (d.isServer) {
        const size = 22;
        const points = Array.from({length: 6}, (_, i) => {
          const angle = (i * 60 - 90) * Math.PI / 180;
          return `${Math.cos(angle) * size},${Math.sin(angle) * size}`;
        }).join(' ');
        el.append('polygon')
          .attr('points', points)
          .attr('fill', getNodeColor(d))
          .attr('fill-opacity', 0.2)
          .attr('stroke', getNodeColor(d))
          .attr('stroke-width', 2.5);
      } else {
        el.append('circle')
          .attr('r', 18)
          .attr('fill', getNodeColor(d))
          .attr('fill-opacity', d.isQuarantined ? 0.3 : 0.15)
          .attr('stroke', getNodeColor(d))
          .attr('stroke-width', d.isQuarantined ? 3 : d.isAtRisk ? 2.5 : 2);
      }
    });

    // Node icon
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-size', '14px')
      .text(d => {
        if (d.isServer) return '⬡';
        if (d.isQuarantined) return '🔒';
        if (d.isAtRisk) return '⚠';
        if (d.isSelf) return '◉';
        return '●';
      })
      .attr('fill', d => getNodeColor(d));

    // Node label
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '36px')
      .attr('font-size', '11px')
      .attr('font-family', 'var(--font-mono)')
      .attr('fill', 'var(--text-muted)')
      .text(d => {
        let label = d.isServer ? `🖥 ${d.name}` : d.name;
        if (d.isQuarantined) label = `🔒 ${d.name}`;
        if (d.isAtRisk) label = `⚠ ${d.name}`;
        return label.length > 16 ? label.slice(0, 14) + '…' : label;
      });

    // Animation tick
    simulation.on('tick', () => {
      link
        .attr('x1', d => d.source.x)
        .attr('y1', d => d.source.y)
        .attr('x2', d => d.target.x)
        .attr('y2', d => d.target.y);
      node.attr('transform', d => `translate(${d.x},${d.y})`);
    });

    return () => simulation.stop();
  }, [devices, scores, quarantineAlerts, communicationEdges, atRiskIps]);

  function getNodeColor(d) {
    if (d.isQuarantined) return '#ef4444';
    if (d.isAtRisk) return '#f59e0b';
    if (d.anomalyScore > 0.7) return '#f59e0b';
    if (d.isSelf) return '#00F0FF';
    if (!d.isOnline) return '#64748B';
    return '#22c55e';
  }

  // Get threat report for selected node
  const selectedReport = selectedNode ? getReportForIp(selectedNode.ip) : null;
  const selectedQuarantine = selectedNode ? quarantineAlerts.find(a => a.ip === selectedNode.ip) : null;
  const reportText = selectedQuarantine?.threatReport || selectedReport?.report || null;

  return (
    <div className="network-graph-container" ref={containerRef}>
      {/* Status Bar */}
      <div className="graph-status-bar glass-panel">
        <div className="status-item">
          <Brain size={14} />
          <span>AI: {mlOnline ? '🧠 Neural' : '📏 Rules'}</span>
          <span className={`status-dot-small ${mlOnline ? 'online' : 'offline'}`} />
        </div>
        <div className="status-item">
          <Wifi size={14} />
          <span>Nodes: {onlineDevices.length}</span>
        </div>
        {scores.filter(s => s.score > 0.3).length > 0 && (
          <div className="status-item">
            <Zap size={14} />
            <span>{scores.filter(s => s.score > 0.3).length} monitored</span>
          </div>
        )}
      </div>

      <svg ref={svgRef} className="network-svg" />

      {/* Selected Node Info Panel */}
      {selectedNode && (
        <div className="node-info-panel glass-panel">
          <button className="close-btn" onClick={() => setSelectedNode(null)}>×</button>
          <h4>{selectedNode.name}</h4>
          <div className="info-row">
            <span className="label">IP</span>
            <span className="value text-mono">{selectedNode.ip}</span>
          </div>
          <div className="info-row">
            <span className="label">Status</span>
            <span className={`value ${selectedNode.isQuarantined ? 'text-danger' : selectedNode.isAtRisk ? 'text-warning' : selectedNode.isOnline ? 'text-success' : 'text-muted'}`}>
              {selectedNode.isQuarantined ? '🔒 Quarantined' : selectedNode.isAtRisk ? '⚠ At Risk' : selectedNode.isOnline ? '● Online' : '○ Offline'}
            </span>
          </div>
          <div className="info-row">
            <span className="label">Anomaly Score</span>
            <div className="score-bar-container">
              <div
                className="score-bar"
                style={{
                  width: `${selectedNode.anomalyScore * 100}%`,
                  background: selectedNode.anomalyScore > 0.7 ? '#ef4444' :
                              selectedNode.anomalyScore > 0.3 ? '#f59e0b' : '#22c55e'
                }}
              />
              <span className="score-text">{(selectedNode.anomalyScore * 100).toFixed(1)}%</span>
            </div>
          </div>
          {selectedNode.anomalyType && (
            <div className="info-row">
              <span className="label">Threat Type</span>
              <span className="value threat-badge">{selectedNode.anomalyType}</span>
            </div>
          )}
          {/* xAI Threat Report */}
          {reportText && (
            <div className="threat-report-section">
              <span className="label">🤖 AI Threat Report</span>
              <p className="threat-report-text">{reportText}</p>
            </div>
          )}
        </div>
      )}

      {/* Quarantine Alerts */}
      {quarantineAlerts.map((alert, i) => (
        <div key={i} className="quarantine-alert-banner">
          <AlertTriangle size={16} />
          <span>🚨 <strong>{alert.ip}</strong> quarantined — {alert.type || 'anomaly'} ({(alert.score * 100).toFixed(0)}%)</span>
        </div>
      ))}

      {/* Legend */}
      <div className="graph-legend glass-panel">
        <div className="legend-item"><span className="legend-dot" style={{background: '#00F0FF'}} />You (⬡=Server)</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#22c55e'}} />Normal</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#f59e0b'}} />At Risk / Suspicious</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#ef4444'}} />Quarantined</div>
      </div>
    </div>
  );
};
